"""Support access: the platform owner uses a customer's account, safely and visibly."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from app.core.security import create_access_token
from app.models.audit_log import AuditLog
from app.models.notification import Notification
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from sqlalchemy import select

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def shared_test_db(monkeypatch):
    """The middleware opens its own sessions instead of using get_db."""
    from tests.conftest import TestSessionLocal

    monkeypatch.setattr("app.db.session.AsyncSessionLocal", TestSessionLocal)
    monkeypatch.setattr(
        "app.middleware.tenant_middleware.AsyncSessionLocal", TestSessionLocal,
    )


def _signed_in(user: User) -> tuple[UserSession, str]:
    now = datetime.now(timezone.utc)
    session = UserSession(
        id=uuid.uuid4(), user_id=user.id, token_hash=uuid.uuid4().hex, is_active=True,
        expires_at=now + timedelta(hours=1), last_active_at=now,
    )
    return session, create_access_token(user.id, user.role, session_id=str(session.id))


@pytest.fixture
async def people(test_db):
    """The platform owner and a customer, both signed in."""
    tenant = Tenant(id=uuid.uuid4(), name="Acme", slug="acme-support")
    owner = User(
        id=uuid.uuid4(), email="owner@example.com", hashed_password="x", role="owner",
        is_superuser=True, is_owner=True, is_active=True, token_version=1,
    )
    customer = User(
        id=uuid.uuid4(), email="ana@acme.com", hashed_password="x", full_name="Ana",
        tenant_id=tenant.id, role="analyst", is_active=True, token_version=1,
    )
    owner_session, owner_token = _signed_in(owner)
    customer_session, _ = _signed_in(customer)
    test_db.add_all([tenant, owner, customer, owner_session, customer_session])
    await test_db.commit()
    return tenant, owner, customer, {"Authorization": f"Bearer {owner_token}"}


async def _start(client, tenant, user, headers, reason="Ticket 42: charts do not load"):
    return await client.post(
        f"/api/v1/admin/tenants/{tenant.id}/impersonate/{user.id}",
        json={"reason": reason}, headers=headers,
    )


async def test_support_access_is_a_visible_logged_session(client, test_db, people):
    tenant, owner, customer, owner_headers = people
    res = await _start(client, tenant, customer, owner_headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["impersonating"] == "ana@acme.com" and body["expires_in"] == 3600
    support = {"Authorization": f"Bearer {body['access_token']}"}

    me = await client.get("/api/v1/users/me", headers=support)
    assert me.status_code == 200 and me.json()["email"] == "ana@acme.com"

    sessions = (await test_db.execute(
        select(UserSession).where(UserSession.user_id == customer.id),
    )).scalars().all()
    assert [s.device_name for s in sessions].count("Platform support") == 1

    notes = (await test_db.execute(
        select(Notification).where(Notification.user_id == customer.id),
    )).scalars().all()
    assert len(notes) == 1 and "Ticket 42" in notes[0].message

    log = (await test_db.execute(
        select(AuditLog).where(AuditLog.action == "admin.impersonate"),
    )).scalar_one()
    assert log.actor_user_id == owner.id and log.extra_metadata["reason"].startswith("Ticket 42")


async def test_support_access_cannot_change_sign_in_or_account(client, people):
    tenant, _, customer, owner_headers = people
    token = (await _start(client, tenant, customer, owner_headers)).json()["access_token"]
    support = {"Authorization": f"Bearer {token}"}

    blocked = [
        ("post", "/api/v1/users/me/change-password", {"current_password": "a", "new_password": "b"}),
        ("patch", "/api/v1/users/me", {"full_name": "Changed"}),
        ("patch", "/api/v1/profile/me", {"full_name": "Changed"}),
        ("post", "/api/v1/auth/mfa/disable", {"code": "000000"}),
        ("post", "/api/v1/auth/logout-all", None),
        ("post", "/api/v1/users/me/api-keys", {"name": "k"}),
        ("delete", "/api/v1/profile/sessions", None),
    ]
    for method, path, payload in blocked:
        kwargs = {"headers": support}
        if payload is not None:
            kwargs["json"] = payload
        res = await getattr(client, method)(path, **kwargs)
        assert res.status_code == 403, (path, res.status_code, res.text)
        assert "support has access" in res.text, (path, res.text)

    # Looking is allowed
    assert (await client.get("/api/v1/profile/me", headers=support)).status_code != 403


async def test_ending_support_access_stops_the_token(client, test_db, people):
    tenant, _, customer, owner_headers = people
    token = (await _start(client, tenant, customer, owner_headers)).json()["access_token"]
    support = {"Authorization": f"Bearer {token}"}

    assert (await client.post("/api/v1/auth/logout", headers=support)).status_code == 200
    assert (await client.get("/api/v1/users/me", headers=support)).status_code == 401


async def test_owner_accounts_and_vague_reasons_are_refused(client, test_db, people):
    tenant, _, customer, owner_headers = people
    other_owner = User(
        id=uuid.uuid4(), email="boss@acme.com", hashed_password="x", tenant_id=tenant.id,
        role="owner", is_active=True, token_version=1,
    )
    test_db.add(other_owner)
    await test_db.commit()

    assert (await _start(client, tenant, other_owner, owner_headers)).status_code == 403
    assert (await _start(client, tenant, customer, owner_headers, reason="x")).status_code == 422

    # A customer cannot start support access
    session, token = _signed_in(customer)
    test_db.add(session)
    await test_db.commit()
    res = await _start(client, tenant, customer, {"Authorization": f"Bearer {token}"})
    assert res.status_code == 403


async def test_support_token_without_a_session_is_rejected(client, people):
    _, owner, customer, _ = people
    forged = create_access_token(customer.id, "analyst", actor_id=str(owner.id))
    res = await client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {forged}"})
    assert res.status_code == 401


async def test_colleagues_do_not_see_each_others_notifications(client, test_db, people):
    tenant, _, customer, owner_headers = people
    assert (await _start(client, tenant, customer, owner_headers)).status_code == 200

    colleague = User(
        id=uuid.uuid4(), email="bo@acme.com", hashed_password="x", tenant_id=tenant.id,
        role="analyst", is_active=True, token_version=1,
    )
    session, token = _signed_in(colleague)
    announcement = Notification(
        title="Maintenance tonight", message="The site is down from 22:00.", category="System",
        priority="Low", tenant_id=tenant.id, user_id=None, is_read=False, status="Unread",
        is_pinned=False, is_archived=False,
    )
    test_db.add_all([colleague, session, announcement])
    await test_db.commit()
    headers = {"Authorization": f"Bearer {token}"}

    titles = [n["title"] for n in (await client.get("/api/v1/notifications", headers=headers)).json()]
    assert titles == ["Maintenance tonight"]  # not "Support accessed your account"
    assert (await client.get("/api/v1/notifications/stats", headers=headers)).json()["unread"] == 1

    # Marking everything read leaves the customer's own notification alone
    assert (await client.post("/api/v1/notifications/bulk?action=mark_read", headers=headers)).status_code == 200
    mine = (await test_db.execute(select(Notification).where(Notification.user_id == customer.id))).scalar_one()
    await test_db.refresh(mine)
    assert mine.is_read is False
    res = await client.patch(f"/api/v1/notifications/{mine.id}", json={"is_read": True}, headers=headers)
    assert res.status_code == 403
