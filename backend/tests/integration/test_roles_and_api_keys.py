"""Custom roles and API keys."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from app.core.tenant_cache import clear_tenant_cache
from app.models.api_gateway import ApiRequestLog
from app.models.api_key import ApiKey
from app.models.invitation import Invitation
from app.models.tenant_role import TenantRole
from app.permissions.roles import ROLE_PERMISSIONS
from app.services import api_keys
from tests.helpers import present
from tests.integration.test_feature_fixes import (  # noqa: F401  (fixtures)
    in_workspace,
    login,
    new_report,
    owner_headers,
    sales,
)
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    PASSWORD,
    TestSessionLocal,
    isolated,
    world,
)

pytestmark = pytest.mark.asyncio

TEAM = f"{API}/tenant-team"
KEYS = f"{API}/users/me/api-keys"


# ─── Inviting ─────────────────────────────────────────────────────────────────


async def test_owner_without_organization_can_invite_the_first_admin(
    client, world, owner_headers,
):
    body = {"email": "boss@new.com", "role": "org_admin"}

    # The organization has to be chosen, it is never guessed
    res = await client.post(f"{API}/invitations", headers=owner_headers, json=body)
    assert res.status_code == 422

    body["tenant_id"] = str(world.beta.id)
    res = await client.post(f"{API}/invitations", headers=owner_headers, json=body)
    assert res.status_code == 200, res.text
    assert res.json()["tenant_id"] == str(world.beta.id)

    res = await client.get(f"{API}/invitations", headers=owner_headers)
    assert [i["email"] for i in res.json()] == ["boss@new.com"]


# ─── Custom roles ─────────────────────────────────────────────────────────────


@pytest_asyncio.fixture
async def new_role(client, world):
    async def create(base="analyst", permissions=("DATASET_QUERY",), name="Trainee"):
        res = await client.post(
            f"{TEAM}/roles",
            headers=world.headers("org_admin"),
            json={"name": name, "base_role": base, "permissions": list(permissions)},
        )
        assert res.status_code == 201, res.text
        return res.json()["data"]

    return create


async def assign(client, world, user, **body):
    return await client.patch(
        f"{TEAM}/members/{world.users[user].id}/role",
        headers=world.headers("org_admin"), json=body,
    )


async def test_custom_role_limits_what_a_member_can_do(
    client, world, in_workspace, sales, new_role,
):
    headers = in_workspace("analyst")
    new_dashboard = {"name": "Sales", "layout_json": {"widgets": []}}

    res = await client.post(
        f"{API}/tenant-dashboards", headers=headers, json=new_dashboard,
    )
    assert res.status_code == 201 or res.status_code == 200, res.text

    role = await new_role()
    assert role["permissions"] == ["DATASET_VIEW", "DATASET_QUERY", "REPORT_VIEW"]
    res = await assign(client, world, "analyst", custom_role_id=role["id"])
    assert res.status_code == 200, res.text
    assert res.json()["data"]["role"] == "analyst"

    # Still allowed
    res = await client.get(f"{API}/tenant-datasets/{sales.id}", headers=headers)
    assert res.status_code == 200, res.text

    # Switched off
    for method, path, body in (
        ("POST", "/tenant-dashboards", new_dashboard),
        ("POST", "/tenant-charts/", {}),
        ("GET", f"/datasets/{sales.id}/download-url", None),
        ("POST", "/ai/sessions", {}),
        ("POST", "/tenant-reports/generate", {}),
        ("DELETE", f"/tenant-datasets/{sales.id}", None),
    ):
        res = await client.request(method, f"{API}{path}", headers=headers, json=body)
        assert res.status_code == 403, (path, res.status_code, res.text)

    me = (await client.get(f"{API}/auth/me", headers=headers)).json()
    assert me["custom_role_name"] == "Trainee"
    assert me["permissions"] == role["permissions"]

    # A change of the role applies at once
    res = await client.put(
        f"{TEAM}/roles/{role['id']}", headers=world.headers("org_admin"),
        json={
            "name": "Builder", "base_role": "analyst",
            "permissions": ["DATASET_CREATE_DASHBOARD"],
        },
    )
    assert res.status_code == 200, res.text
    assert res.json()["data"]["members"] == 1
    res = await client.post(
        f"{API}/tenant-dashboards", headers=headers, json=new_dashboard,
    )
    assert res.is_success, res.text

    # A built-in role replaces the custom one
    res = await assign(client, world, "analyst", role="analyst")
    assert res.json()["data"]["custom_role_name"] is None
    me = (await client.get(f"{API}/auth/me", headers=headers)).json()
    assert set(me["permissions"]) == set(ROLE_PERMISSIONS["analyst"])


async def test_custom_role_can_not_exceed_its_base_role(client, world):
    admin = world.headers("org_admin")
    for body in (
        {"name": "X", "base_role": "viewer", "permissions": ["DATASET_UPLOAD"]},
        {"name": "X", "base_role": "org_admin", "permissions": []},
        {"name": "X", "base_role": "owner", "permissions": []},
    ):
        res = await client.post(f"{TEAM}/roles", headers=admin, json=body)
        assert res.status_code == 422, res.text

    for role in ("manager", "analyst", "viewer"):
        res = await client.post(
            f"{TEAM}/roles", headers=world.headers(role), json={"name": "X"},
        )
        assert res.status_code == 403


async def test_custom_role_of_another_organization_can_not_be_assigned(
    client, test_db, world,
):
    foreign = TenantRole(
        tenant_id=world.beta.id, name="Other",
        permissions={"base_role": "manager", "allowed": ["TEAM_INVITE"]},
    )
    test_db.add(foreign)
    await test_db.commit()

    res = await assign(client, world, "viewer", custom_role_id=str(foreign.id))
    assert res.status_code == 404
    res = await client.post(
        f"{API}/invitations", headers=world.headers("org_admin"),
        json={"email": "a@b.com", "role": "viewer", "custom_role_id": str(foreign.id)},
    )
    assert res.status_code == 404
    for method in ("PUT", "DELETE"):
        res = await client.request(
            method, f"{TEAM}/roles/{foreign.id}", headers=world.headers("org_admin"),
            json={"name": "Mine"},
        )
        assert res.status_code == 404


async def test_custom_role_can_stop_a_manager_from_inviting(client, world, new_role):
    invite = {"email": "new@acme.com", "role": "viewer"}
    manager = world.headers("manager")
    res = await client.post(f"{API}/invitations", headers=manager, json=invite)
    assert res.status_code == 200, res.text

    role = await new_role("manager", ["DATASET_UPLOAD"])
    await assign(client, world, "manager", custom_role_id=role["id"])
    res = await client.post(f"{API}/invitations", headers=manager, json=invite)
    assert res.status_code == 403


async def test_invitation_with_a_custom_role(client, test_db, world, new_role):
    admin = world.headers("org_admin")
    role = await new_role("analyst", ["DATASET_UPLOAD"])
    res = await client.post(
        f"{API}/invitations", headers=admin,
        json={"email": "new@acme.com", "role": "viewer", "custom_role_id": role["id"]},
    )
    assert res.status_code == 200, res.text
    assert res.json()["role"] == "analyst"

    # Used by an open invitation
    res = await client.delete(f"{TEAM}/roles/{role['id']}", headers=admin)
    assert res.status_code == 409

    invitation = await test_db.scalar(select(Invitation))
    # SQLite gives the date back without a time zone
    invitation.expires_at = invitation.expires_at.replace(tzinfo=timezone.utc)
    await test_db.commit()
    token = invitation.token
    res = await client.post(
        f"{API}/auth/accept-invite",
        json={"token": token, "full_name": "New", "password": PASSWORD},
    )
    assert res.status_code == 200, res.text
    user = res.json()["user"]
    assert user["custom_role_name"] == "Trainee"
    assert "DATASET_UPLOAD" in user["permissions"]
    assert "REPORT_CREATE" not in user["permissions"]

    # Used by a member, then free again
    res = await client.delete(f"{TEAM}/roles/{role['id']}", headers=admin)
    assert res.status_code == 409
    res = await client.patch(
        f"{TEAM}/members/{user['id']}/role", headers=admin, json={"role": "viewer"},
    )
    assert res.status_code == 200, res.text
    res = await client.delete(f"{TEAM}/roles/{role['id']}", headers=admin)
    assert res.status_code == 200, res.text


async def test_viewers_can_not_create_public_links_or_dashboards(
    client, in_workspace, sales,
):
    for path, body in (
        ("/share-links", {"dataset_id": str(sales.id)}),
        ("/tenant-dashboards", {"name": "x"}),
    ):
        res = await client.post(f"{API}{path}", headers=in_workspace("viewer"), json=body)
        assert res.status_code == 403, res.text
    res = await client.post(
        f"{API}/share-links", headers=in_workspace("manager"),
        json={"dataset_id": str(sales.id)},
    )
    assert res.status_code == 200, res.text


# ─── API keys ─────────────────────────────────────────────────────────────────


@pytest_asyncio.fixture
async def new_key(client, test_db, world, monkeypatch):
    world.acme.plan = "professional"
    await test_db.commit()
    api_keys._local_counts.clear()

    async def no_redis():
        raise ConnectionError

    monkeypatch.setattr(api_keys, "get_redis_pool", no_redis)

    async def create(role="analyst", **body):
        res = await client.post(
            KEYS, headers=world.headers(role), json={"name": "Script", **body},
        )
        assert res.status_code == 200, res.text
        return res.json()

    return create


def bearer(key):
    return {"Authorization": f"Bearer {key['raw_key']}"}


async def test_api_key_reads_the_data_of_its_organization(
    client, test_db, world, sales, new_key,
):
    await world.dataset(world.beta, name="Secret")
    key = await new_key()
    assert key["access"] == "read"
    assert key["raw_key"].startswith(key["prefix"])

    for headers in (
        bearer(key),
        {"X-API-Key": key["raw_key"]},
        # Another organization in the header changes nothing
        {**bearer(key), "X-Tenant-ID": str(world.beta.id)},
    ):
        res = await client.get(f"{API}/tenant-datasets/", headers=headers)
        assert res.status_code == 200, res.text
        assert "Sales" in res.text
        assert "Secret" not in res.text
        assert res.headers["X-Tenant-ID"] == str(world.acme.id)

    # The key is stored as a hash, and its use is counted
    row = await test_db.scalar(
        select(ApiKey).execution_options(populate_existing=True),
    )
    assert key["raw_key"] not in (row.hashed_key, row.prefix)
    assert row.usage_count == 3
    assert row.last_used_at is not None
    assert await test_db.scalar(select(func.count(ApiRequestLog.id))) == 3


async def test_api_key_does_not_open_accounts_team_or_settings(
    client, world, new_key,
):
    key = await new_key("org_admin", access="write")
    for method, path in (
        ("GET", "/auth/me"),
        ("GET", "/users/me"),
        ("GET", "/users/me/api-keys"),
        ("POST", "/users/me/api-keys"),
        ("GET", "/profile/me"),
        ("GET", "/tenant-team/"),
        ("GET", "/tenant-settings/profile"),
        ("GET", "/org/billing/summary"),
        ("POST", "/invitations"),
        ("GET", "/owner/billing/overview"),
        ("POST", "/share-links"),
        ("GET", "/datasetsx"),
    ):
        res = await client.request(
            method, f"{API}{path}", headers=bearer(key), json={"name": "x"},
        )
        assert res.status_code == 403, (path, res.status_code)


async def test_read_only_api_key_can_not_change_anything(
    client, world, sales, new_key,
):
    read = await new_key("org_admin")
    res = await client.delete(f"{API}/tenant-datasets/{sales.id}", headers=bearer(read))
    assert res.status_code == 403
    assert "read-only" in res.json()["message"]

    write = await new_key("org_admin", access="write")
    assert write["access"] == "write"
    res = await client.delete(f"{API}/tenant-datasets/{sales.id}", headers=bearer(write))
    assert res.status_code == 200, res.text


async def test_api_key_has_the_permissions_of_its_creator(
    client, world, in_workspace, new_key,
):
    key = await new_key("viewer", access="write")
    res = await client.post(
        f"{API}/tenant-dashboards",
        headers={**bearer(key), "x-workspace-id": str(world.workspace.id)},
        json={"name": "x"},
    )
    assert res.status_code == 403


async def test_api_key_stops_working(client, test_db, world, new_key, monkeypatch):
    key = await new_key()

    async def status():
        res = await client.get(f"{API}/tenant-datasets/", headers=bearer(key))
        return res.status_code

    assert await status() == 200

    async def check(obj, field, value, expected):
        old = getattr(obj, field)
        for now, answer in ((value, expected), (old, 200)):
            setattr(obj, field, now)
            await test_db.commit()
            # As TenantService.set_active does. Matters only when Redis is running.
            await clear_tenant_cache(world.acme.id, world.acme.slug)
            assert await status() == answer, field

    row = await test_db.scalar(select(ApiKey))
    analyst = world.users["analyst"]
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    await check(row, "expires_at", past, 401)
    await check(row, "is_active", False, 401)
    await check(analyst, "is_active", False, 401)
    await check(analyst, "tenant_id", world.beta.id, 401)
    await check(world.acme, "plan", "starter", 403)
    await check(world.acme, "is_suspended", True, 403)
    await check(world.acme, "is_deleted", True, 401)
    assert await status() == 200

    monkeypatch.setattr(api_keys.settings, "API_KEY_REQUESTS_PER_MINUTE", 1)
    assert await status() == 429

    res = await client.get(
        f"{API}/tenant-datasets/", headers={"Authorization": "Bearer sk_live_wrong"},
    )
    assert res.status_code == 401


async def test_admin_can_revoke_every_key_of_the_organization(
    client, test_db, world, new_key,
):
    key = await new_key("analyst")
    foreign = ApiKey(
        user_id=world.users["viewer"].id, tenant_id=world.beta.id,
        name="Other", prefix="sk_live_", hashed_key=uuid.uuid4().hex,
    )
    test_db.add(foreign)
    await test_db.commit()

    res = await client.get(f"{KEYS}/organization", headers=world.headers("manager"))
    assert res.status_code == 403
    admin = world.headers("org_admin")
    res = await client.get(f"{KEYS}/organization", headers=admin)
    assert [(k["name"], k["owner"]) for k in res.json()] == [("Script", "analyst")]

    res = await client.delete(f"{KEYS}/{key['id']}", headers=world.headers("manager"))
    assert res.status_code == 404
    res = await client.delete(f"{KEYS}/{foreign.id}", headers=admin)
    assert res.status_code == 404
    res = await client.delete(f"{KEYS}/{key['id']}", headers=admin)
    assert res.status_code == 200
    res = await client.get(f"{API}/tenant-datasets/", headers=bearer(key))
    assert res.status_code == 401


async def test_api_keys_need_the_right_plan(client, world):
    res = await client.post(KEYS, headers=world.headers("analyst"), json={"name": "x"})
    assert res.status_code == 403


# ─── Live updates ─────────────────────────────────────────────────────────────


async def test_signed_out_sessions_get_no_live_updates(client, monkeypatch, world):
    from app.api.v1 import websockets

    monkeypatch.setattr(websockets, "AsyncSessionLocal", TestSessionLocal)
    headers = await login(client)
    token = headers["Authorization"].removeprefix("Bearer ")
    user = present(await websockets.get_user_from_token(token))
    assert user.id == world.users["viewer"].id

    res = await client.post(f"{API}/auth/logout", headers=headers)
    assert res.status_code == 200, res.text
    assert await websockets.get_user_from_token(token) is None
