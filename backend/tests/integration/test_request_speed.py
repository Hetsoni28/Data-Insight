"""Every page makes many requests, so the work before each endpoint must stay small."""

import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from app.api import deps
from app.core.exceptions import UnauthorizedException
from app.core.security import create_access_token
from app.db.redis import FailFastPool
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from redis.asyncio import Connection, Redis
from redis.exceptions import ConnectionError
from tests.helpers import present
from sqlalchemy import event

pytestmark = pytest.mark.asyncio


@pytest.fixture
async def device(test_db):
    """A signed-in device, its user and the access token it uses."""
    tenant = Tenant(id=uuid.uuid4(), name="Acme", slug="acme-speed")
    user = User(
        id=uuid.uuid4(), email="speed@example.com", hashed_password="x",
        tenant_id=tenant.id, role="analyst", is_active=True, token_version=1,
    )
    now = datetime.now(timezone.utc)
    session = UserSession(
        id=uuid.uuid4(), user_id=user.id, token_hash=uuid.uuid4().hex, is_active=True,
        expires_at=now + timedelta(hours=1), last_active_at=now,
    )
    test_db.add_all([tenant, user, session])
    await test_db.commit()
    token = create_access_token(user.id, "analyst", session_id=str(session.id))
    return user, session, token


async def test_login_check_uses_one_query(client, test_db, device):
    _, session, token = device
    headers = {"Authorization": f"Bearer {token}"}
    statements = []
    engine = test_db.bind.sync_engine

    def record(_conn, _cursor, statement, *_):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        assert (await client.get("/api/v1/users/me", headers=headers)).status_code == 200
        login_checks = [s for s in statements if "user_sessions" in s]
        assert len(login_checks) == 1, login_checks

        # "Last active" is saved again when the last time is old enough
        session.last_active_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        await test_db.commit()
        statements.clear()
        assert (await client.get("/api/v1/users/me", headers=headers)).status_code == 200
        assert any(s.startswith("UPDATE user_sessions") for s in statements)
    finally:
        event.remove(engine, "before_cursor_execute", record)


async def test_login_check_still_refuses(test_db, device):
    user, session, token = device
    assert present((await deps.authenticate_token(test_db, token))[1]).id == session.id

    # A session that does not exist, and an invalid id
    for sid in (str(uuid.uuid4()), "not-an-id"):
        with pytest.raises(UnauthorizedException):
            await deps.authenticate_token(
                test_db, create_access_token(user.id, "analyst", session_id=sid),
            )

    # The session of somebody else
    other = User(id=uuid.uuid4(), email="o@example.com", hashed_password="x", is_active=True)
    theirs = UserSession(
        id=uuid.uuid4(), user_id=other.id, token_hash=uuid.uuid4().hex, is_active=True,
        expires_at=session.expires_at, last_active_at=session.last_active_at,
    )
    test_db.add_all([other, theirs])
    await test_db.commit()
    stolen = create_access_token(user.id, "analyst", session_id=str(theirs.id))
    with pytest.raises(UnauthorizedException):
        await deps.authenticate_token(test_db, stolen)

    # A device that was signed out
    session.is_active = False
    await test_db.commit()
    with pytest.raises(UnauthorizedException):
        await deps.authenticate_token(test_db, token)


async def test_requests_do_not_wait_for_a_missing_redis(monkeypatch):
    attempts = []

    async def refuse(_self):
        attempts.append(1)
        raise ConnectionError("refused")

    monkeypatch.setattr(Connection, "connect", refuse)
    pool = FailFastPool.from_url("redis://127.0.0.1:1/0")
    for _ in range(5):
        with pytest.raises(ConnectionError):
            await Redis(connection_pool=pool).get("key")
    assert len(attempts) == 1

    # Tried again after a while
    pool._down_until = time.monotonic() - 1
    with pytest.raises(ConnectionError):
        await Redis(connection_pool=pool).get("key")
    assert len(attempts) == 2
