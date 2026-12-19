"""Non-AI feature fixes: saved views, user removal, dataset routes, billing access, developer apps."""

import uuid

import pytest
from sqlalchemy import select

from app.core.security import create_access_token, hash_token
from app.models.api_gateway import OAuthClient
from app.models.user import User
from app.models.user_profile import UserProfile
from tests.integration.test_security_fixes import (  # noqa: F401
    API,
    PASSWORD_HASH,
    isolated,
    world,
)

pytestmark = pytest.mark.asyncio


async def _owner(test_db, world):
    owner = User(
        email="owner@platform.com", full_name="Owner", hashed_password=PASSWORD_HASH,
        role="owner", is_owner=True, is_active=True, is_email_verified=True, token_version=1,
        tenant_id=world.acme.id,
    )
    test_db.add(owner)
    await test_db.commit()
    return owner, {"Authorization": f"Bearer {create_access_token(str(owner.id), 'owner', str(world.acme.id), 1)}"}


async def test_saved_views_are_kept_per_user(client, world):
    h = world.headers("analyst")
    assert (await client.get(f"{API}/tenant-analytics/saved-views", headers=h)).json() == {"views": []}

    res = await client.post(f"{API}/tenant-analytics/saved-views", headers=h,
                            json={"name": "  North only ", "filters": {"region": "North"}})
    assert res.status_code == 200, res.text
    view = res.json()
    assert view["name"] == "North only"

    views = (await client.get(f"{API}/tenant-analytics/saved-views", headers=h)).json()["views"]
    assert [v["id"] for v in views] == [view["id"]]
    # Another user does not see it
    other = (await client.get(f"{API}/tenant-analytics/saved-views", headers=world.headers("viewer"))).json()
    assert other == {"views": []}

    res = await client.delete(f"{API}/tenant-analytics/saved-views/{view['id']}", headers=h)
    assert res.status_code == 200
    assert (await client.get(f"{API}/tenant-analytics/saved-views", headers=h)).json() == {"views": []}
    res = await client.delete(f"{API}/tenant-analytics/saved-views/{view['id']}", headers=h)
    assert res.status_code == 404


async def test_saved_view_needs_a_name(client, world):
    res = await client.post(f"{API}/tenant-analytics/saved-views", headers=world.headers("analyst"),
                            json={"name": "   ", "filters": {}})
    assert res.status_code == 422


async def test_removing_a_user_with_a_profile_works(client, world, test_db):
    _, headers = await _owner(test_db, world)
    viewer = world.users["viewer"]
    test_db.add(UserProfile(user_id=viewer.id, preferences={"theme": "dark"}))
    await test_db.commit()

    res = await client.delete(f"{API}/users/{viewer.id}/revoke", headers=headers)
    assert res.status_code == 200, res.text
    test_db.expire_all()
    assert (await test_db.execute(select(User).where(User.id == viewer.id))).scalar_one_or_none() is None


async def test_dataset_routes_refuse_another_organizations_dataset(client, world):
    theirs = await world.dataset(world.beta)
    h = world.headers("org_admin")
    for path in ("insights", "charts", "preview"):
        res = await client.get(f"{API}/tenant-datasets/{theirs.id}/{path}", headers=h)
        assert res.status_code == 404, (path, res.status_code, res.text)


async def test_only_admins_open_billing(client, world):
    for path, method in (("/billing/portal", "GET"), ("/billing/checkout", "POST")):
        kw = {"json": {"plan": "starter"}} if method == "POST" else {}
        res = await client.request(method, API + path, headers=world.headers("viewer"), **kw)
        assert res.status_code == 403, (path, res.text)


async def test_developer_apps_register_edit_rotate_revoke(client, world, test_db):
    _, h = await _owner(test_db, world)
    base = f"{API}/owner/api-gateway/oauth-clients"

    bad = await client.post(base, headers=h, json={"name": "App", "redirect_uri": "http://evil.example/cb", "scopes": ["read:all"]})
    assert bad.status_code == 422  # plain http only for localhost
    bad = await client.post(base, headers=h, json={"name": "App", "redirect_uri": "https://ok.example/cb", "scopes": ["root"]})
    assert bad.status_code == 422

    res = await client.post(base, headers=h, json={"name": " Zapier ", "redirect_uri": "https://zap.example/cb",
                                                  "scopes": ["read:datasets", "read:datasets"]})
    assert res.status_code == 201, res.text
    app = res.json()
    secret = app["client_secret"]
    assert app["name"] == "Zapier" and app["scopes"] == ["read:datasets"]
    stored = await test_db.get(OAuthClient, uuid.UUID(app["id"]))
    assert stored.client_secret_hash == hash_token(secret) and secret not in str(stored.__dict__)

    listed = (await client.get(base, headers=h)).json()["clients"]
    assert [c["id"] for c in listed] == [app["id"]] and "client_secret" not in listed[0]

    res = await client.put(f"{base}/{app['id']}", headers=h, json={"name": "Zapier 2", "active": False})
    assert res.json()["name"] == "Zapier 2" and res.json()["is_active"] is False

    rotated = (await client.post(f"{base}/{app['id']}/rotate-secret", headers=h)).json()["client_secret"]
    assert rotated != secret
    test_db.expire_all()
    assert (await test_db.get(OAuthClient, uuid.UUID(app["id"]))).client_secret_hash == hash_token(rotated)

    assert (await client.delete(f"{base}/{app['id']}", headers=h)).status_code == 204
    assert (await client.get(base, headers=h)).json()["clients"] == []
    assert (await client.delete(f"{base}/{app['id']}", headers=h)).status_code == 404


async def test_developer_apps_are_owner_only(client, world):
    res = await client.post(f"{API}/owner/api-gateway/oauth-clients", headers=world.headers("org_admin"),
                            json={"name": "x", "redirect_uri": "https://a.example", "scopes": ["read:all"]})
    assert res.status_code == 403
