"""Regression tests for the critical security fixes.

Each test tries the original attack and asserts that it no longer works, or checks
that the legitimate version of the same action still does.
"""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, cast

import polars as pl
import pytest
import pytest_asyncio
from sqlalchemy import select

from app.api.v1 import local_storage
from app.core import otp as otp_service
from app.core import storage
from app.core.exceptions import DataInsightException
from app.core.security import create_access_token, get_password_hash, verify_password
from app.models.dashboard import Dashboard
from app.models.dataset import Dataset, DatasetStatus
from app.models.dataset_alert import DatasetAlert
from app.models.dataset_share_link import DatasetShareLink
from app.models.invitation import Invitation, InvitationStatus
from app.models.tenant import Tenant
from app.models.user import User
from app.models.workspace import Workspace
from app.services.auth import AuthService
from app.services.ingestion.duckdb_engine import DuckDBEngine
from tests.conftest import TestSessionLocal

API = "/api/v1"
PASSWORD = "Original-Pass1"
PASSWORD_HASH = get_password_hash(PASSWORD)  # bcrypt is slow: hash once


# ─── Fixtures ─────────────────────────────────────────────────────────────────


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    """In-memory OTPs, local file storage in a temp folder, no outgoing email."""
    # The middleware and workers open their own sessions instead of using get_db.
    monkeypatch.setattr("app.db.session.AsyncSessionLocal", TestSessionLocal)
    monkeypatch.setattr(
        "app.middleware.tenant_middleware.AsyncSessionLocal",
        TestSessionLocal,
        raising=False,
    )

    async def no_redis(_redis):
        return False

    async def no_op(*args, **kwargs):
        return None

    monkeypatch.setattr(otp_service, "_redis_is_ok", no_redis)
    otp_service._mem_store.clear()
    monkeypatch.setattr(storage, "is_local_storage", lambda: True)
    monkeypatch.setattr(local_storage, "is_local_storage", lambda: True, raising=False)
    monkeypatch.setattr("app.services.email._send", no_op)
    monkeypatch.setattr(
        "app.core.websockets.manager.publish_tenant_event", no_op,
    )
    monkeypatch.chdir(tmp_path)  # uploads/ is relative to the working directory


@pytest_asyncio.fixture
async def world(test_db):
    """Two organizations, with one user per role in the first."""
    acme = Tenant(
        name="Acme", slug="acme", dedicated_db_url="postgresql://u:DB_SECRET@host/db",
    )
    beta = Tenant(name="Beta", slug="beta")
    test_db.add_all([acme, beta])
    await test_db.flush()

    spaces = {}
    for tenant in (acme, beta):
        spaces[tenant.id] = Workspace(tenant_id=tenant.id, name="w", slug=tenant.slug)
        test_db.add(spaces[tenant.id])

    users = {}
    for role in ("org_admin", "manager", "analyst", "viewer"):
        users[role] = User(
            email=f"{role}@acme.com",
            full_name=role,
            hashed_password=PASSWORD_HASH,
            role=role,
            tenant_id=acme.id,
            is_active=True,
            is_email_verified=True,
            token_version=1,
        )
        test_db.add(users[role])
    await test_db.commit()

    def headers(role):
        user = users[role]
        token = create_access_token(str(user.id), role, str(user.tenant_id), 1)
        return {"Authorization": f"Bearer {token}"}

    async def dataset(tenant, name="Sales", **kwargs):
        ds = Dataset(
            tenant_id=tenant.id,
            workspace_id=spaces[tenant.id].id,
            uploaded_by_id=users["org_admin"].id,
            name=name,
            file_type="csv",
            file_url=f"{tenant.id}/datasets/{uuid.uuid4()}.csv",
            file_size_bytes=10,
            original_filename="sales.csv",
            status=DatasetStatus.ready,
            **kwargs,
        )
        test_db.add(ds)
        await test_db.commit()
        return ds

    return SimpleNamespace(
        acme=acme,
        beta=beta,
        users=users,
        headers=headers,
        dataset=dataset,
        workspace=spaces[acme.id],
    )


def write_upload(bucket, path, content):
    target = storage.LOCAL_UPLOADS_DIR / bucket / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)


async def new_invite(db, tenant, role):
    invite = Invitation(
        email=f"{uuid.uuid4().hex}@new.com",
        tenant_id=tenant.id,
        role=role,
        token=uuid.uuid4().hex,
        status=InvitationStatus.PENDING,
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    db.add(invite)
    await db.commit()
    return invite


# ─── 1. Nobody can join without an invitation or the owner's approval ─────────


@pytest.mark.asyncio
async def test_there_is_no_open_sign_up(client, test_db):
    email = "stranger@public.com"
    body = {"email": email, "password": PASSWORD, "full_name": "Stranger", "otp": "654321"}
    for path in ("register", "verify-email", "resend-otp"):
        res = await client.post(f"{API}/auth/{path}", json=body)
        assert res.status_code in (404, 405), path
    assert await test_db.scalar(select(User).where(User.email == email)) is None


@pytest.mark.asyncio
async def test_requested_access_works_only_after_approval(client, test_db):
    email = "buyer@bigcompany.com"
    res = await client.post(
        f"{API}/auth/request-access",
        json={
            "email": email, "password": PASSWORD, "full_name": "Buyer",
            "requested_role": "org_admin",
        },
    )
    assert res.status_code == 200, res.text

    login = {"email": email, "password": PASSWORD}
    res = await client.post(f"{API}/auth/login", json=login)
    assert res.status_code == 403
    assert "access_token" not in res.json()

    user = await test_db.scalar(select(User).where(User.email == email))
    assert not user.is_active
    user.is_active = True  # what the owner's Approve button does
    await test_db.commit()

    res = await client.post(f"{API}/auth/login", json=login)
    assert res.status_code == 200, res.text
    assert res.json()["access_token"]


# ─── 2. No universal code, and codes cannot be guessed ────────────────────────


@pytest.mark.asyncio
async def test_123456_does_not_reset_a_password(client, world):
    res = await client.post(
        f"{API}/auth/reset-password",
        json={
            "email": "viewer@acme.com", "otp": "123456", "new_password": "Hacked-Pass1",
        },
    )
    assert res.status_code >= 400
    assert verify_password(PASSWORD, world.users["viewer"].hashed_password)


@pytest.mark.asyncio
async def test_universal_code_is_gone(monkeypatch):
    monkeypatch.setattr(otp_service, "_generate_otp", lambda: "654321")
    create = otp_service.create_password_reset_otp
    verify = otp_service.verify_password_reset_otp
    await create(None, "a@b.com")
    assert not await verify(None, "a@b.com", "123456")
    assert await verify(None, "a@b.com", "654321")
    assert not await verify(None, "a@b.com", "654321"), "codes are single use"


@pytest.mark.asyncio
async def test_code_is_discarded_after_too_many_guesses(monkeypatch):
    monkeypatch.setattr(otp_service, "_generate_otp", lambda: "654321")
    await otp_service.create_password_reset_otp(None, "a@b.com")
    for _ in range(5):
        assert not await otp_service.verify_password_reset_otp(None, "a@b.com", "000000")
    assert not await otp_service.verify_password_reset_otp(None, "a@b.com", "654321")

    # A freshly requested code starts with a clean counter.
    await otp_service.create_password_reset_otp(None, "a@b.com")
    assert not await otp_service.verify_password_reset_otp(None, "a@b.com", "000000")
    assert await otp_service.verify_password_reset_otp(None, "a@b.com", "654321")


# ─── 3. Uploaded files need a signed link ─────────────────────────────────────


@pytest.mark.asyncio
async def test_files_are_not_public(client, tmp_path):
    write_upload("datasets", "t1/sales.csv", b"secret-data")
    (tmp_path / "secret.env").write_text("KEY=1")

    for url in ("/storage/datasets/t1/sales.csv", "/storage/%2E%2E/secret.env"):
        res = await client.get(API + url)
        assert res.status_code in (403, 404), url


@pytest.mark.asyncio
async def test_signed_link_works_only_for_its_own_file(client):
    write_upload("datasets", "t1/my sales.csv", b"mine")
    write_upload("datasets", "t2/sales.csv", b"theirs")

    url = await storage.get_signed_url("datasets", "t1/my sales.csv")
    res = await client.get(url)
    assert (res.status_code, res.content) == (200, b"mine")

    query = url.split("?")[1]
    res = await client.get(f"{API}/storage/datasets/t2/sales.csv?{query}")
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_signed_link_expires_and_cannot_leave_the_bucket(client, tmp_path):
    write_upload("datasets", "a.csv", b"x")
    (tmp_path / "uploads" / "secret.env").write_text("KEY=1")

    expired = await storage.get_signed_url("datasets", "a.csv", expires_in=-1)
    assert (await client.get(expired)).status_code == 403

    assert storage.resolve_local_path("datasets", "../secret.env") is None
    assert storage.resolve_local_path("..", "secret.env") is None
    assert storage.resolve_local_path("datasets", "a.csv") is not None


@pytest.mark.asyncio
async def test_dataset_cannot_be_pointed_at_another_organizations_file(client, world):
    for path in (
        f"{world.beta.id}/datasets/x.csv",
        f"{world.acme.id}/../{world.beta.id}/x.csv",
        f"{world.acme.id}\\..\\..\\.env",
    ):
        res = await client.post(
            f"{API}/tenant-datasets/upload",
            headers=world.headers("org_admin"),
            json={
                "name": "x",
                "file_type": "csv",
                "file_url": path,
                "file_size_bytes": 1,
                "original_filename": "x.csv",
                "workspace_id": str(world.workspace.id),
            },
        )
        assert res.status_code == 400, path


# ─── 4. SQL queries cannot reach the server ───────────────────────────────────


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT content FROM read_text('{path}')",
        "SELECT * FROM read_csv('{path}')",
        "SELECT * FROM '{path}'",
        "SELECT * FROM glob('{folder}/*')",
        "SELECT * FROM arrow_table",  # a Python variable inside execute_query
    ],
)
def test_sql_cannot_read_server_files_or_memory(tmp_path, sql):
    secret = tmp_path / "secret.csv"
    secret.write_text("TOPSECRET\n1\n")
    sql = sql.format(path=secret.as_posix(), folder=tmp_path.as_posix())
    with pytest.raises(DataInsightException):
        DuckDBEngine.execute_query(pl.DataFrame({"a": [1]}), sql)


def test_sql_sandbox_cannot_be_switched_off():
    conn = DuckDBEngine._create_connection()
    with pytest.raises(Exception, match="(?i)lock|cannot"):
        conn.execute("SET enable_external_access = true")
    # Locked configuration: no other setting (such as the memory limit) changes either
    with pytest.raises(Exception, match="(?i)lock"):
        conn.execute("SET memory_limit = '64GB'")
    conn.close()


def test_normal_sql_still_works():
    df = pl.DataFrame({"region": ["N", "S", "N"], "revenue": [10, 20, 5]})
    for table in ("dataset", "data"):
        result = DuckDBEngine.execute_query(
            df, f"SELECT region, SUM(revenue) FROM {table} GROUP BY 1 ORDER BY 1",
        )
        assert [[r[0], int(r[1])] for r in result["rows"]] == [["N", 15], ["S", 20]]
    assert DuckDBEngine.compute_histogram(df, "revenue", 2)
    two_numeric = df.with_columns(cost=pl.col("revenue") * 2)
    assert DuckDBEngine.compute_correlation_matrix(two_numeric)["matrix"]


@pytest.mark.asyncio
async def test_alert_rejects_sql_and_foreign_datasets(client, world, monkeypatch):
    from app.worker.tasks import excel_tasks

    monkeypatch.setattr(
        excel_tasks.evaluate_single_alert_task, "delay", lambda *a: None,
    )
    mine, theirs = await world.dataset(world.acme), await world.dataset(world.beta)
    alert = {"name": "a", "metric_column": "revenue", "threshold_value": 1}

    async def create(ds, condition):
        res = await client.post(
            f"{API}/tenant-datasets/{ds.id}/alerts",
            headers=world.headers("org_admin"),
            json={**alert, "condition": condition},
        )
        return res.status_code

    assert await create(mine, "IN (SELECT 1) OR 1 >") == 422
    assert await create(theirs, ">") == 404
    assert await create(mine, ">") == 200


# ─── 5. Nobody can invite or request a platform owner ─────────────────────────


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/invitations", "/tenant-team/invitations"])
@pytest.mark.parametrize("role", ["owner", "Owner", "superuser"])
async def test_org_admin_cannot_invite_owner(client, test_db, world, path, role):
    res = await client.post(
        API + path,
        headers=world.headers("org_admin"),
        json={"email": "evil@x.com", "role": role},
    )
    assert res.status_code == 403
    assert not (await test_db.execute(select(Invitation))).scalars().all()


@pytest.mark.asyncio
async def test_valid_invitations_still_work(client, world):
    cases = [
        ("org_admin", "org_admin", 200),
        ("org_admin", "viewer", 200),
        ("manager", "analyst", 200),
        ("manager", "org_admin", 403),
    ]
    for inviter, role, expected in cases:
        res = await client.post(
            f"{API}/invitations",
            headers=world.headers(inviter),
            json={"email": f"{uuid.uuid4().hex}@x.com", "role": role},
        )
        assert res.status_code == expected, (inviter, role)
        if expected == 200:
            assert res.json()["token"]


@pytest.mark.asyncio
async def test_old_owner_invitation_cannot_be_accepted(client, test_db, world):
    bad = await new_invite(test_db, world.acme, "owner")
    good = await new_invite(test_db, world.acme, "analyst")

    async def accept(invite):
        return await client.post(
            f"{API}/auth/accept-invite",
            json={"token": invite.token, "full_name": "n", "password": PASSWORD},
        )

    assert (await accept(bad)).status_code >= 400
    assert (await accept(good)).status_code == 200
    owners = await test_db.execute(select(User).where(User.role == "owner"))
    assert not owners.scalars().all()


@pytest.mark.asyncio
async def test_owner_role_cannot_be_requested_or_approved(client, test_db, world):
    service = AuthService(test_db, cast(Any, None))
    with pytest.raises(DataInsightException):
        await service.request_access("a@x.com", PASSWORD, "A", "owner")
    pending = await service.request_access("b@x.com", PASSWORD, "B", "viewer")
    # "tenant_admin" is what the public form sends for Organization Admin.
    await service.request_access("c@x.com", PASSWORD, "C", "tenant_admin")

    # A request stored before this fix must not become an owner on approval.
    pending.role = "owner"
    platform_owner = User(
        email="root@x.com", hashed_password="x", role="owner", is_owner=True,
        is_active=True, is_email_verified=True, token_version=1,
    )
    test_db.add(platform_owner)
    await test_db.commit()
    from app.api.v1.users import approve_user

    with pytest.raises(DataInsightException):
        await approve_user(pending.id, test_db, platform_owner)
    assert pending.is_active is False


# ─── 6. Invite tokens and database credentials stay private ───────────────────


@pytest.mark.asyncio
async def test_invite_tokens_are_only_shown_to_people_who_can_grant_the_role(
    client, test_db, world,
):
    await new_invite(test_db, world.acme, "org_admin")
    await new_invite(test_db, world.acme, "viewer")
    expected = {
        "viewer": {"org_admin": False, "viewer": False},
        "analyst": {"org_admin": False, "viewer": False},
        "manager": {"org_admin": False, "viewer": True},
        "org_admin": {"org_admin": True, "viewer": True},
    }
    for role, visible in expected.items():
        res = await client.get(
            f"{API}/tenant-team/invitations", headers=world.headers(role),
        )
        assert res.status_code == 200
        rows = res.json()["data"]
        assert {r["role"]: bool(r["token"]) for r in rows} == visible, role
        assert {r["role"]: bool(r["invite_url"]) for r in rows} == visible, role

    res = await client.get(f"{API}/invitations", headers=world.headers("manager"))
    assert {r["role"]: bool(r["token"]) for r in res.json()} == expected["manager"]


@pytest.mark.asyncio
async def test_manager_cannot_get_an_admin_token_by_resending(client, test_db, world):
    invite = await new_invite(test_db, world.acme, "org_admin")
    res = await client.post(
        f"{API}/invitations/{invite.id}/resend", headers=world.headers("manager"),
    )
    assert res.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/tenants/me", "/tenant-settings/profile"])
async def test_database_credentials_are_never_returned(client, world, path):
    res = await client.get(API + path, headers=world.headers("org_admin"))
    assert res.status_code == 200
    assert "dedicated_db_url" not in res.json()
    assert "DB_SECRET" not in res.text


# ─── 7. Dashboards cannot show another organization's data ────────────────────


@pytest.mark.asyncio
async def test_dashboard_widget_cannot_load_foreign_dataset(client, test_db, world):
    def profile(value):
        return {"columns": {"city": {"top_values": [
            {"value": value, "count": 9}, {"value": "other", "count": 4},
        ]}}}

    mine = await world.dataset(world.acme, profile=profile("ACME-CITY"))
    theirs = await world.dataset(world.beta, profile=profile("BETA-SECRET"))
    # Both files are readable, so only the ownership check keeps theirs out
    for ds, city in ((mine, "ACME-CITY"), (theirs, "BETA-SECRET")):
        write_upload("datasets", ds.file_url, f"city,sales\n{city},9\n".encode())
    widgets = [
        {"id": str(i), "type": "chart_bar",
         "config": {"dataset_id": ds_id, "xAxis": "city", "yAxis": "sales"}}
        for i, ds_id in enumerate([theirs.id.hex, mine.id.hex, "not-a-uuid"])
    ]
    test_db.add(Dashboard(
        tenant_id=world.acme.id,
        created_by_id=world.users["viewer"].id,
        name="d",
        layout_json={"widgets": widgets},
    ))
    await test_db.commit()

    res = await client.get(
        f"{API}/tenant-dashboards", headers=world.headers("viewer"),
    )
    assert res.status_code == 200
    assert "BETA-SECRET" not in res.text
    assert "ACME-CITY" in res.text


# ─── 8. Clean exports do not collide between organizations ────────────────────


@pytest.mark.asyncio
async def test_same_named_exports_stay_separate(client, test_db, world):
    from app.worker.tasks import excel_tasks

    mine, theirs = await world.dataset(world.acme), await world.dataset(world.beta)
    for ds in (mine, theirs):
        write_upload("datasets", ds.file_url, b"city,sales\nA,1\nB,2\nC,3\n")
        await excel_tasks._generate_clean_export_safe(
            SimpleNamespace(retry=lambda exc: exc), str(ds.id), "u",
        )
        await test_db.refresh(ds)
        assert ds.status == DatasetStatus.ready, ds.error_message

    assert mine.excel_url != theirs.excel_url
    for ds in (mine, theirs):
        assert ds.excel_url.startswith(f"clean_export::{ds.tenant_id}/")

    res = await client.get(
        f"{API}/tenant-datasets/{mine.id}/clean-export-download",
        headers=world.headers("org_admin"),
    )
    assert res.status_code == 200
    assert 'filename="Clean_Sales.xlsx"' in res.headers["content-disposition"]


@pytest.mark.asyncio
async def test_old_unscoped_exports_are_not_served(client, test_db, world):
    write_upload("datasets", "Clean_Sales.xlsx", b"maybe someone else's data")
    ds = await world.dataset(world.acme, excel_url="clean_export::Clean_Sales.xlsx")
    link = DatasetShareLink(
        dataset_id=ds.id, tenant_id=world.acme.id,
        created_by_id=world.users["org_admin"].id, token="share-token",
    )
    test_db.add(link)
    await test_db.commit()

    res = await client.get(
        f"{API}/tenant-datasets/{ds.id}/clean-export-download",
        headers=world.headers("org_admin"),
    )
    assert res.status_code == 404
    res = await client.get(f"{API}/share-links/share-token/clean-download")
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_share_page_keeps_the_label_private(client, test_db, world):
    """The label is the sharer's own note ("for whom"); the public page never shows it."""
    ds = await world.dataset(world.acme)
    test_db.add(DatasetShareLink(
        dataset_id=ds.id, tenant_id=world.acme.id, created_by_id=world.users["org_admin"].id,
        token="labelled-token", label="For the bank, do not forward",
    ))
    await test_db.commit()

    res = await client.get(f"{API}/share-links/labelled-token")
    assert res.status_code == 200, res.text
    assert "label" not in res.json()["data"]
    assert "do not forward" not in res.text
