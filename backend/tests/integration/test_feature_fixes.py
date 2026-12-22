"""Regression tests for features that used to crash or silently do nothing."""
import io
import json
import uuid
from datetime import datetime, timedelta, timezone

import openpyxl
import polars as pl
import pyotp
import pytest
import pytest_asyncio
from sqlalchemy import select

from app.core import storage
from app.core.security import create_access_token
from app.models.dashboard import Dashboard
from app.models.notification import Notification
from app.models.report import Report, ReportStatus
from app.models.support import SupportTicket
from app.models.tenant import PlanType, Tenant
from app.models.user import User
from app.models.user_session import UserSession
from app.services.entitlements import PLAN_CATALOG
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    PASSWORD,
    PASSWORD_HASH,
    isolated,
    world,
    write_upload,
)

pytestmark = pytest.mark.asyncio

CSV = b"region,revenue\nNorth,10\nSouth,20\nNorth,5\n"
BLUEPRINT = {
    "domain": "Retail",
    "executiveKPIs": [{"label": "Revenue", "value": "35", "change": "+5%"}],
    "topInsights": ["=HYPERLINK(\"http://evil\")", "North leads"],
    "keyMetrics": [{"name": "<b>margin</b>", "value": 3}],
}


# ─── Helpers ──────────────────────────────────────────────────────────────────


@pytest_asyncio.fixture
async def owner_headers(test_db, world):
    owner = User(
        email="owner@platform.com",
        hashed_password=PASSWORD_HASH,
        role="owner",
        is_owner=True,
        is_active=True,
        is_email_verified=True,
        token_version=1,
    )
    test_db.add(owner)
    await test_db.commit()
    token = create_access_token(str(owner.id), "owner", None, 1)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def in_workspace(world):
    """Headers for a role, with the active workspace selected."""
    return lambda role: {
        **world.headers(role), "x-workspace-id": str(world.workspace.id),
    }


@pytest_asyncio.fixture
async def sales(world):
    ds = await world.dataset(world.acme, profile={})
    write_upload(storage.DATASETS_BUCKET, ds.file_url, CSV)
    return ds


@pytest.fixture
def no_celery(monkeypatch):
    """Collect background jobs instead of sending them to a queue."""
    from app.worker.tasks import excel_tasks

    jobs = []
    monkeypatch.setattr(
        excel_tasks.generate_ai_excel_task, "delay", lambda *a: jobs.append(a),
    )
    return jobs


@pytest_asyncio.fixture
async def new_report(test_db, world, sales):
    async def create(creator="analyst", tenant=None, **kwargs):
        tenant = tenant or world.acme
        values = {
            "title": "Q1 Report",
            "status": ReportStatus.ready,
            "progress": 100,
            "ai_blueprint": BLUEPRINT,
        }
        report = Report(
            tenant_id=tenant.id,
            workspace_id=world.workspace.id,
            dataset_id=sales.id,
            created_by_id=world.users[creator].id,
            **{**values, **kwargs},
        )
        test_db.add(report)
        await test_db.commit()
        return report

    return create


async def login(client, email="viewer@acme.com", password=PASSWORD):
    client.cookies.clear()
    res = await client.post(
        f"{API}/auth/login", json={"email": email, "password": password},
    )
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


# ─── 1. Creating an organization ──────────────────────────────────────────────


async def test_create_organization_ignores_the_requested_plan(client, test_db):
    user = User(
        email="founder@new.com",
        hashed_password="x",
        role="viewer",
        is_active=True,
        is_email_verified=True,
        token_version=1,
    )
    test_db.add(user)
    await test_db.commit()
    token = create_access_token(str(user.id), "viewer", None, 1)

    res = await client.post(
        f"{API}/tenants",
        json={"name": "New Co", "plan": "enterprise"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 201, res.text
    tenant = await test_db.scalar(select(Tenant).where(Tenant.name == "New Co"))
    assert tenant.plan == "starter"
    assert tenant.max_users == PLAN_CATALOG["starter"].users


# ─── 2. Login with a second factor ────────────────────────────────────────────


async def test_mfa_setup_and_login(client, world):
    headers = world.headers("viewer")
    setup = (await client.post(f"{API}/auth/mfa/setup", headers=headers)).json()
    assert setup["qr_code_base64"]
    totp = pyotp.TOTP(setup["secret"])
    res = await client.post(
        f"{API}/auth/mfa/enable",
        headers=headers,
        json={
            "code": totp.now(),
            "secret": setup["secret"],
            "recovery_codes": setup["recovery_codes"],
        },
    )
    assert res.status_code == 200, res.text

    res = await client.post(
        f"{API}/auth/login", json={"email": "viewer@acme.com", "password": PASSWORD},
    )
    challenge = res.json()
    assert challenge["mfa_required"] and not challenge.get("access_token")
    res = await client.post(
        f"{API}/auth/login/mfa",
        json={"mfa_token": challenge["mfa_token"], "code": totp.now()},
    )
    assert res.status_code == 200, res.text
    assert res.json()["access_token"]


# ─── 3. Charts ────────────────────────────────────────────────────────────────


async def test_structured_chart_query(client, in_workspace, sales):
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/query/structured",
        headers=in_workspace("analyst"),
        json={"dimension": "region", "metric": "revenue", "aggregation": "sum"},
    )
    assert res.status_code == 200, res.text
    assert res.json()["rows"] == [["South", 20], ["North", 15]]


async def test_dataset_query_with_filter(client, in_workspace, sales):
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/query",
        headers=in_workspace("analyst"),
        json={
            "dimensions": ["region"],
            "metrics": [{"field": "revenue", "aggregation": "max"}],
            "filters": [{"field": "region", "operator": "eq", "value": "North"}],
        },
    )
    assert res.status_code == 200, res.text
    assert "North" in res.text and "South" not in res.text


async def test_text_to_chart_finds_the_file(client, in_workspace, sales, monkeypatch):
    from app.services.ai import visual_sql_agent

    async def answer(self, question, df, **kwargs):
        return {"rows": df.height, "columns": df.columns}

    monkeypatch.setattr(
        visual_sql_agent.VisualSQLAgent, "execute_and_synthesize", answer,
    )
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/nl-chart",
        headers=in_workspace("analyst"),
        json={"query": "revenue by region"},
    )
    assert res.status_code == 200, res.text
    assert res.json()["data"] == {"rows": 3, "columns": ["region", "revenue"]}


# ─── 4. AI cleaning ───────────────────────────────────────────────────────────


async def test_cleaning_apply_saves_the_cleaned_file(
    client, test_db, in_workspace, sales, no_celery,
):
    dirty = CSV + b"South,20\n"
    write_upload(storage.DATASETS_BUCKET, sales.file_url, dirty)
    sales.file_size_bytes = len(dirty)
    await test_db.commit()

    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/cleaning/apply",
        headers=in_workspace("org_admin"),
        json={"operations": [{"operation": "drop_duplicates"}]},
    )
    assert res.status_code == 200, res.text
    stored = await storage.download_file_bytes(storage.DATASETS_BUCKET, sales.file_url)
    df = pl.read_csv(io.BytesIO(stored))
    assert df.rows() == [("North", 10), ("South", 20), ("North", 5)]
    await test_db.refresh(sales)
    assert sales.row_count == 3
    assert sales.file_size_bytes == len(stored)
    assert no_celery


async def test_cleaning_apply_says_so_when_no_fix_fits(
    client, test_db, in_workspace, sales, no_celery,
):
    before = await storage.download_file_bytes(storage.DATASETS_BUCKET, sales.file_url)
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/cleaning/apply",
        headers=in_workspace("org_admin"),
        json={"operations": [{"column": "revenue", "operation": "to_uppercase"}]},
    )
    assert res.status_code == 422
    assert "Look for problems again" in res.json()["detail"]
    assert await storage.download_file_bytes(storage.DATASETS_BUCKET, sales.file_url) == before


# ─── 5. Report download, export and builder ───────────────────────────────────


@pytest.mark.parametrize("link", ["path", "expired_url"])
async def test_download_returns_the_saved_file(
    client, test_db, in_workspace, new_report, link,
):
    report = await new_report()
    path = f"{report.tenant_id}/reports/{report.id}/My report.xlsx"
    write_upload(storage.REPORTS_BUCKET, path, b"the saved file")
    if link == "path":
        report.generation_config = {"output_file_url": path}
    else:
        report.output_url = (
            f"https://x.supabase.co/storage/v1/object/sign/reports/"
            f"{path.replace(' ', '%20')}?token=expired"
        )
    await test_db.commit()

    res = await client.get(
        f"{API}/tenant-reports/{report.id}/download", headers=in_workspace("analyst"),
    )
    assert res.status_code == 200, res.text
    assert res.content == b"the saved file"


async def test_download_builds_a_file_when_none_is_saved(
    client, in_workspace, new_report,
):
    report = await new_report(title="Ventes d’été")
    res = await client.get(
        f"{API}/tenant-reports/{report.id}/download", headers=in_workspace("analyst"),
    )
    assert res.status_code == 200, res.text
    assert openpyxl.load_workbook(io.BytesIO(res.content)).sheetnames


async def test_download_never_leaves_the_organization_folder(
    client, test_db, world, in_workspace, new_report,
):
    other = f"{world.beta.id}/reports/x/secret.xlsx"
    write_upload(storage.REPORTS_BUCKET, other, b"beta secret")
    for path in (other, f"{world.acme.id}/../{other}"):
        report = await new_report(generation_config={"output_file_url": path})
        res = await client.get(
            f"{API}/tenant-reports/{report.id}/download",
            headers=in_workspace("analyst"),
        )
        assert res.content != b"beta secret"


async def test_export_csv_and_json(client, in_workspace, new_report):
    report = await new_report()
    url = f"{API}/tenant-reports/{report.id}/export"
    headers = in_workspace("manager")

    res = await client.post(url, headers=headers, json={"format_type": "csv"})
    assert res.status_code == 200, res.text
    assert "attachment" in res.headers["content-disposition"]
    text = res.content.decode("utf-8-sig")
    assert "North leads" in text and "margin" in text
    # Spreadsheet programs run cells that start with "=" as formulas
    assert "'=HYPERLINK" in text
    assert not [l for l in text.splitlines() if l.lstrip('"').startswith(("=", "@"))]

    res = await client.post(url, headers=headers, json={"format_type": "json"})
    assert res.status_code == 200
    assert "North leads" in json.dumps(res.json())

    res = await client.post(url, headers=headers, json={"format_type": "exe"})
    assert res.status_code == 422


async def test_pdf_export_is_a_pdf_or_a_clear_error(client, in_workspace, new_report):
    report = await new_report()
    res = await client.post(
        f"{API}/tenant-reports/{report.id}/export",
        headers=in_workspace("manager"),
        json={"format_type": "pdf"},
    )
    if res.status_code == 200:
        assert res.content.startswith(b"%PDF")
    else:
        assert res.status_code == 503


async def test_pdf_markup_is_escaped():
    from app.services import report_export_service as export

    html = export.ReportExportService()._build_pdf_html(
        export._escape(BLUEPRINT), "Title",
    )
    assert "<b>margin</b>" not in html and "&lt;b&gt;margin" in html
    assert "fonts.googleapis.com" not in html


async def test_report_builder_query(client, test_db, world, in_workspace, sales):
    body = {
        "dataset_id": str(sales.id),
        "dimensions": ["region"],
        "metrics": [{"field": "revenue", "aggregation": "sum"}],
    }
    url = f"{API}/tenant-reports/query"
    res = await client.post(url, headers=in_workspace("analyst"), json=body)
    assert res.status_code == 200, res.text
    assert sorted(res.json()["data"]["rows"]) == [["North", 15], ["South", 20]]

    foreign = await world.dataset(world.beta)
    res = await client.post(
        url,
        headers=in_workspace("analyst"),
        json={**body, "dataset_id": str(foreign.id)},
    )
    assert res.status_code == 404

    res = await client.post(
        url, headers=in_workspace("analyst"), json={**body, "dimensions": ["nope"]},
    )
    assert res.status_code in (400, 422)


# ─── 6. Who may delete what ───────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("role", "creator", "allowed"),
    [
        ("org_admin", "analyst", True),
        ("manager", "analyst", True),
        ("analyst", "analyst", True),
        ("analyst", "manager", False),
        ("viewer", "manager", False),
    ],
)
async def test_delete_report_permissions(
    client, test_db, in_workspace, new_report, role, creator, allowed,
):
    report = await new_report(creator)
    res = await client.post(
        f"{API}/tenant-reports/{report.id}/action/delete", headers=in_workspace(role),
    )
    assert res.status_code == (200 if allowed else 403), res.text
    await test_db.refresh(report)
    assert report.is_deleted is allowed


async def test_report_list_says_who_made_each_report(
    client, world, in_workspace, new_report,
):
    report = await new_report("analyst")
    res = await client.get(f"{API}/tenant-reports", headers=in_workspace("viewer"))
    assert res.status_code == 200, res.text
    listed = next(r for r in res.json()["data"] if r["id"] == str(report.id))
    assert listed["created_by_id"] == str(world.users["analyst"].id)


@pytest.mark.parametrize(
    ("role", "creator", "allowed"),
    [
        ("org_admin", "analyst", True),
        ("analyst", "analyst", True),
        ("analyst", "manager", False),
        ("viewer", "manager", False),
    ],
)
async def test_delete_dataset_permissions(
    client, test_db, world, in_workspace, sales, role, creator, allowed,
):
    sales.uploaded_by_id = world.users[creator].id
    await test_db.commit()
    res = await client.delete(
        f"{API}/tenant-datasets/{sales.id}", headers=in_workspace(role),
    )
    assert (res.status_code == 200) is allowed, res.text
    await test_db.refresh(sales)
    assert sales.is_deleted is allowed


async def test_archive_and_duplicate_report(client, test_db, in_workspace, new_report):
    report = await new_report()
    url = f"{API}/tenant-reports/{report.id}/action"
    headers = in_workspace("analyst")

    assert (await client.post(f"{url}/duplicate", headers=headers)).status_code == 200
    copies = (
        await test_db.scalars(select(Report).where(Report.id != report.id))
    ).all()
    # A copy that stays "generating" would never finish
    assert [(c.status, c.ai_blueprint) for c in copies] == [("ready", BLUEPRINT)]

    assert (await client.post(f"{url}/archive", headers=headers)).status_code == 200
    await test_db.refresh(report)
    assert not report.is_deleted

    assert (await client.post(f"{url}/explode", headers=headers)).status_code == 400


# ─── 7. Owner pages ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "page",
    ["admin/monitoring"]
    + [
        f"owner/storage/{name}"
        for name in (
            "overview", "analytics", "organizations", "buckets", "files", "backups",
            "activity",
        )
    ],
)
async def test_owner_pages_load(client, owner_headers, world, page):
    res = await client.get(f"{API}/{page}", headers=owner_headers)
    assert res.status_code == 200, res.text


async def test_owner_upload_and_download(client, owner_headers, world):
    res = await client.post(
        f"{API}/owner/storage/files/upload",
        headers=owner_headers,
        files={"file": ("../../evil.csv", CSV, "text/csv")},
    )
    assert res.status_code == 201, res.text
    res = await client.get(
        f"{API}/owner/storage/files/{res.json()['file_id']}/download",
        headers=owner_headers,
    )
    assert res.status_code == 200, res.text
    assert res.content == CSV

    res = await client.post(
        f"{API}/owner/storage/files/upload",
        headers=world.headers("org_admin"),
        files={"file": ("a.csv", CSV, "text/csv")},
    )
    assert res.status_code == 403


# ─── 8. Support tickets ───────────────────────────────────────────────────────


async def test_support_ticket_lifecycle(client, test_db, world, owner_headers):
    headers = world.headers("org_admin")
    res = await client.post(
        f"{API}/support/tickets",
        headers=headers,
        json={"subject": "Help", "description": "It broke"},
    )
    assert res.status_code in (200, 201), res.text
    url = f"{API}/support/tickets/{res.json()['id']}"
    res = await client.patch(url, headers=owner_headers, json={"status": "resolved"})
    assert res.status_code == 200, res.text

    ticket = await test_db.scalar(select(SupportTicket))
    # The columns have no time zone, and Postgres rejects aware datetimes for them
    assert SupportTicket.created_at.default.arg(None).tzinfo is None
    assert ticket.resolved_at.tzinfo is None


# ─── 9. Notifications ─────────────────────────────────────────────────────────


async def test_notification_preferences_are_saved(client, test_db, world):
    res = await client.patch(
        f"{API}/notifications/preferences",
        headers=world.headers("viewer"),
        json={"billing_alerts": False},
    )
    assert res.status_code == 200, res.text
    await test_db.refresh(world.users["viewer"])
    assert world.users["viewer"].notification_preferences["billing_alerts"] is False


async def test_mark_notification_as_read(client, test_db, world):
    note = Notification(
        title="t", message="m", category="Security", priority="Low", type="x",
        user_id=world.users["viewer"].id, tenant_id=world.acme.id,
    )
    test_db.add(note)
    await test_db.commit()
    res = await client.patch(
        f"{API}/notifications/{note.id}",
        headers=world.headers("viewer"),
        json={"is_read": True},
    )
    assert res.status_code == 200, res.text
    await test_db.refresh(note)
    assert note.is_read


# ─── 10. Suspending an organization, signing out a device ─────────────────────


async def test_suspended_organization_is_locked_out(client, world, owner_headers):
    url = f"{API}/admin/tenants/{world.acme.id}/status"
    page = f"{API}/tenant-team/roles"
    headers = world.headers("org_admin")
    assert (await client.get(page, headers=headers)).status_code == 200

    res = await client.patch(url, headers=owner_headers, json={"is_active": False})
    assert res.status_code == 200, res.text
    assert (await client.get(page, headers=headers)).status_code in (402, 403)

    await client.patch(url, headers=owner_headers, json={"is_active": True})
    assert (await client.get(page, headers=headers)).status_code == 200


async def test_signed_out_device_loses_access(client, test_db, world):
    laptop, phone = await login(client), await login(client)
    me = f"{API}/auth/me"
    sessions = (await client.get(f"{API}/profile/sessions", headers=phone)).json()
    assert [s["is_current"] for s in sessions].count(True) == 1
    other = next(s for s in sessions if not s["is_current"])

    res = await client.delete(f"{API}/profile/sessions/{other['id']}", headers=phone)
    assert res.status_code == 200, res.text
    assert (await client.get(me, headers=laptop)).status_code == 401
    assert (await client.get(me, headers=phone)).status_code == 200


async def test_signed_out_device_cannot_refresh(client, test_db, world):
    res = await client.post(
        f"{API}/auth/login", json={"email": "viewer@acme.com", "password": PASSWORD},
    )
    res = await client.post(
        f"{API}/auth/refresh", json={"refresh_token": res.json()["refresh_token"]},
    )
    assert res.status_code == 200, res.text
    token = res.json()["refresh_token"]
    for session in (await test_db.scalars(select(UserSession))).all():
        session.is_active = False
    await test_db.commit()
    res = await client.post(f"{API}/auth/refresh", json={"refresh_token": token})
    assert res.status_code == 401


async def test_change_password_keeps_only_this_device(client, world):
    laptop, phone = await login(client), await login(client)
    url = f"{API}/users/me/change-password"
    res = await client.post(
        url,
        headers=phone,
        json={"current_password": "wrong", "new_password": "Brand-New-Pass1"},
    )
    # 401 would make the website sign the user out because of a typo
    assert res.status_code in (400, 422)
    res = await client.post(
        url,
        headers=phone,
        json={"current_password": PASSWORD, "new_password": "Brand-New-Pass1"},
    )
    assert res.status_code == 200, res.text
    assert (await client.get(f"{API}/auth/me", headers=laptop)).status_code == 401
    await login(client, password="Brand-New-Pass1")


async def test_logout_all(client, world):
    laptop, phone = await login(client), await login(client)
    res = await client.post(f"{API}/auth/logout-all", headers=phone)
    assert res.status_code == 200, res.text
    for device in (laptop, phone):
        assert (await client.get(f"{API}/auth/me", headers=device)).status_code == 401


# ─── 11. Dedicated database ───────────────────────────────────────────────────


async def test_saving_a_dedicated_database_keeps_the_organization_working(
    client, test_db, world, monkeypatch,
):
    from app.db.router import TenantDatabaseRouter

    async def reachable(url):
        return True, None, 1.0

    monkeypatch.setattr(TenantDatabaseRouter, "test_connection", reachable)
    world.acme.plan = PlanType.enterprise
    await test_db.commit()
    headers = world.headers("org_admin")
    res = await client.put(
        f"{API}/tenants/me/database",
        headers=headers,
        json={
            "db_connection_type": "dedicated",
            "dedicated_db_url": "postgresql://u:TOP_SECRET@db.example.com/x",
        },
    )
    assert res.status_code == 200, res.text

    await test_db.refresh(world.acme)
    assert world.acme.provisioning_status == "pending"
    assert world.acme.db_connection_type == "shared"  # the data is still there
    assert "TOP_SECRET" not in world.acme.dedicated_db_url
    res = await client.get(f"{API}/tenants/me", headers=headers)
    assert res.status_code == 200
    assert "TOP_SECRET" not in res.text


# ─── 12. Excel report worker ──────────────────────────────────────────────────


async def test_excel_report_is_generated(
    client, test_db, in_workspace, new_report,
):
    from app.worker.tasks import report_tasks

    report = await new_report(status=ReportStatus.queued, ai_blueprint=None)

    await report_tasks._run_excel_pipeline(None, str(report.id))

    await test_db.refresh(report)
    assert report.status == "ready", report.error_message
    assert report.ai_blueprint["facts"]["rows"] > 0  # the figures it was made from are kept
    res = await client.get(
        f"{API}/tenant-reports/{report.id}/download", headers=in_workspace("analyst"),
    )
    assert len(res.content) == report.output_size_bytes
    assert openpyxl.load_workbook(io.BytesIO(res.content)).sheetnames == [
        "Summary", "Breakdown", "Over time", "Numbers", "Unusual values", "Data quality", "Columns", "Data",
    ]


# ─── 14. Routes the website called but that did not exist ─────────────────────


async def test_personal_data_export(client, world, sales):
    res = await client.post(
        f"{API}/profile/data-export", headers=world.headers("org_admin"),
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["account"]["email"] == "org_admin@acme.com"
    assert [d["name"] for d in data["datasets"]] == ["Sales"]
    for secret in ("hashed_password", "mfa_secret", "token_hash", PASSWORD_HASH):
        assert secret not in res.text


async def test_deletion_request_reaches_the_admins_once(client, test_db, world):
    for _ in range(2):
        res = await client.post(
            f"{API}/profile/delete-request", headers=world.headers("viewer"),
        )
        assert res.status_code == 200, res.text
    notes = (await test_db.scalars(select(Notification))).all()
    assert [n.user_id for n in notes] == [world.users["org_admin"].id]
    assert await test_db.get(User, world.users["viewer"].id)


async def test_create_custom_role(client, world):
    url = f"{API}/tenant-team/roles"
    admin = world.headers("org_admin")
    res = await client.post(url, headers=admin, json={"name": "Auditor"})
    assert res.status_code == 201, res.text
    assert "Auditor" in (await client.get(url, headers=admin)).text
    for name in ("auditor", "Viewer", "org_admin"):
        res = await client.post(url, headers=admin, json={"name": name})
        assert res.status_code == 409
    res = await client.post(url, headers=world.headers("manager"), json={"name": "x"})
    assert res.status_code == 403


# ─── 15. Plans and AI quota ───────────────────────────────────────────────────


async def test_plan_change_changes_the_limits(client, test_db, world, owner_headers):
    res = await client.post(
        f"{API}/owner/billing/{world.acme.id}/upgrade",
        headers=owner_headers,
        json={"plan": "enterprise"},
    )
    assert res.status_code == 200, res.text
    await test_db.refresh(world.acme)
    assert (world.acme.plan, world.acme.max_users) == ("enterprise", 9_999)

    res = await client.post(
        f"{API}/owner/billing/{world.acme.id}/upgrade",
        headers=world.headers("org_admin"),
        json={"plan": "enterprise"},
    )
    assert res.status_code == 403


@pytest.mark.parametrize(
    ("previous", "expected"),
    [({"items": {}}, "professional"), ({"current_period_end": 1}, "enterprise")],
)
async def test_stripe_subscription_update(
    test_db, world, monkeypatch, previous, expected,
):
    from app.services import billing

    world.acme.plan = PlanType.enterprise
    world.acme.stripe_subscription_id = "sub_1"
    world.acme.stripe_customer_id = "cus_1"
    await test_db.commit()
    monkeypatch.setattr(billing.settings, "STRIPE_WEBHOOK_SECRET", "whsec_test")
    monkeypatch.setitem(billing.PLAN_PRICE_IDS, "professional", "price_pro")
    event = {
        "id": f"evt_{uuid.uuid4().hex}",
        "type": "customer.subscription.updated",
        "data": {
            "object": {
                "id": "sub_1",
                "customer": "cus_1",
                "status": "active",
                "items": {"data": [{"price": {"id": "price_pro"}}]},
                "metadata": {"tenant_id": str(world.acme.id), "plan": "enterprise"},
            },
            "previous_attributes": previous,
        },
    }
    # Real Stripe objects: unlike dictionaries, they have no .get()
    event = billing.stripe.Event.construct_from(event, "key")
    monkeypatch.setattr(
        billing.stripe.Webhook, "construct_event", lambda *a, **k: event,
    )
    await billing.handle_webhook(b"{}", "sig", test_db)
    await test_db.refresh(world.acme)
    assert world.acme.plan == expected


async def test_ai_quota_restarts_every_month(test_db, world):
    from app.services.entitlements import next_quota_reset
    from app.services.quota_service import QuotaService

    now = datetime.now(timezone.utc)
    tenant = world.acme
    tenant.max_ai_tokens_per_month = 1000
    tenant.current_ai_tokens_used = 1000
    tenant.quota_reset_at = now + timedelta(days=1)
    await test_db.commit()
    service = QuotaService(test_db)
    with pytest.raises(Exception, match="(?i)quota|limit|token"):
        await service.check_ai_quota(tenant.id, 10)

    tenant.quota_reset_at = now - timedelta(days=1)
    await test_db.commit()
    await service.check_ai_quota(tenant.id, 10)
    await test_db.refresh(tenant)
    assert tenant.current_ai_tokens_used == 0
    assert tenant.quota_reset_at.replace(tzinfo=timezone.utc) == next_quota_reset(now)


# ─── 16. Accurate numbers ─────────────────────────────────────────────────────


async def test_viewer_dashboard_shows_real_totals(
    client, test_db, world, in_workspace, sales,
):
    def widget(kind, **config):
        return {"type": kind, "config": {"dataset_id": str(sales.id), **config}}

    by_region = {"dimension": "region", "metric": "revenue"}
    test_db.add(
        Dashboard(
            tenant_id=world.acme.id,
            workspace_id=world.workspace.id,
            created_by_id=world.users["org_admin"].id,
            name="Board",
            primary_dataset_id=sales.id,
            layout_json={
                "widgets": [
                    widget("chart_bar", **by_region, aggregation="sum"),
                    widget("line", **by_region, aggregation="AVG"),
                    widget("pie", xAxis="region", yAxis="region", aggregation="count"),
                    widget("bar", dimension="gone", metric="revenue"),
                    widget("kpi", metric="revenue", aggregation="sum"),
                    widget("kpi", metric="revenue", aggregation="max"),
                    widget("kpi", metric="gone"),
                ],
            },
        ),
    )
    await test_db.commit()

    res = await client.get(f"{API}/tenant-dashboards", headers=in_workspace("viewer"))
    assert res.status_code == 200, res.text
    total, average, count, missing, *kpis = res.json()[0]["widgets"]

    def points(w):
        # Read the rows the way SimpleChartWidget.tsx does
        return [(row[w["x_axis_key"]], row[w["y_axis_key"]]) for row in w["data"]]

    assert points(total) == [("South", 20), ("North", 15)]
    assert points(average) == [("South", 20), ("North", 7.5)]
    assert points(count) == [("North", 2), ("South", 1)]
    assert missing["data"] == []  # not the data of some other column
    assert [k["metrics"]["value"] for k in kpis] == [35, 20, None]


async def test_storage_counter_follows_the_datasets(
    client, test_db, world, in_workspace, sales,
):
    big = await world.dataset(world.acme, name="Big")
    big.file_size_bytes = 5_000
    world.acme.current_storage_bytes = 999_999  # wrong because of earlier deletes
    await test_db.commit()

    res = await client.delete(
        f"{API}/tenant-datasets/{big.id}", headers=in_workspace("org_admin"),
    )
    assert res.status_code == 200, res.text
    await test_db.refresh(world.acme)
    assert world.acme.current_storage_bytes == sales.file_size_bytes


async def test_registered_upload_respects_the_storage_limit(
    client, test_db, world, in_workspace, no_celery,
):
    body = {
        "name": "New",
        "file_type": "csv",
        "file_url": f"{world.acme.id}/datasets/new.csv",
        "original_filename": "new.csv",
        "workspace_id": str(world.workspace.id),
    }
    url = f"{API}/tenant-datasets/upload"
    headers = in_workspace("org_admin")
    world.acme.max_storage_gb = 1
    await test_db.commit()

    res = await client.post(url, headers=headers, json={**body, "file_size_bytes": 2**31})
    assert 400 <= res.status_code < 500, res.text
    res = await client.post(url, headers=headers, json={**body, "file_size_bytes": -5})
    assert res.status_code == 422
    res = await client.post(url, headers=headers, json={**body, "file_size_bytes": 700})
    assert res.status_code == 200, res.text
    await test_db.refresh(world.acme)
    assert world.acme.current_storage_bytes == 700


@pytest.mark.parametrize("stripe_works", [True, False])
async def test_owner_cancel_stops_the_stripe_subscription(
    client, test_db, world, owner_headers, monkeypatch, stripe_works,
):
    from app.services import billing

    cancelled = []

    def cancel(subscription_id):
        if not stripe_works:
            raise billing.stripe.APIConnectionError("offline")
        cancelled.append(subscription_id)

    monkeypatch.setattr(billing.settings, "STRIPE_SECRET_KEY", "sk_test")
    monkeypatch.setattr(billing.stripe.Subscription, "cancel", cancel)
    world.acme.stripe_subscription_id = "sub_1"
    await test_db.commit()

    res = await client.post(
        f"{API}/owner/billing/{world.acme.id}/cancel", headers=owner_headers,
    )
    await test_db.refresh(world.acme)
    if stripe_works:
        assert res.status_code == 200, res.text
        assert cancelled == ["sub_1"]
        assert world.acme.is_suspended
    else:
        # Never claim success while the customer is still being charged
        assert res.status_code == 502
        assert not world.acme.is_suspended
