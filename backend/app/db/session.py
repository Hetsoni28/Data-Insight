# app/db/session.py
import sys
import time
import uuid
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

from sqlalchemy import event
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Session
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.exceptions import TenantMovingException
from app.db.content import is_content, tables_in

# ─── Async Engine ─────────────────────────────────────────────────────────────
# If running inside Celery, we MUST use NullPool because celery uses asyncio.run()
# for each task, creating a new event loop. Using QueuePool will result in
# "Future attached to a different loop" errors when connections are reused.
is_celery = "celery" in sys.argv[0]

engine_kwargs: dict[str, Any] = {"echo": settings.DB_ECHO}

_is_sqlite = "sqlite" in str(settings.DATABASE_URL).lower()

if is_celery or _is_sqlite:
    engine_kwargs["poolclass"] = NullPool
else:
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = 0
    engine_kwargs["pool_use_lifo"] = True  # prefers connections that are in use already

engine = create_async_engine(settings.DATABASE_URL, **engine_kwargs)

# A connection that was not used for this long is tested before it is used again
IDLE_SECONDS = 30


def check_idle_connections(target: AsyncEngine) -> None:
    """Like pool_pre_ping, but only for connections that were idle for a while.

    The test takes three round trips to the database. Before every request that is
    a noticeable delay when the database is in another region.
    """
    pool_engine = target.sync_engine

    @event.listens_for(pool_engine, "checkin")
    def remember_time(_connection, record):
        record.info["idle_since"] = time.monotonic()

    @event.listens_for(pool_engine, "checkout")
    def test_connection(connection, record, _proxy):
        idle_since = record.info.get("idle_since")
        if idle_since is None or time.monotonic() - idle_since < IDLE_SECONDS:
            return
        try:
            pool_engine.dialect.do_ping(connection)
        except Exception as exc:
            # The pool opens a new connection instead
            raise DisconnectionError("The idle connection was closed.") from exc


if "pool_size" in engine_kwargs:
    check_idle_connections(engine)


# ─── Dedicated Databases ──────────────────────────────────────────────────────
@dataclass(frozen=True)
class TenantRoute:
    """Where the content of the current organization is stored."""

    tenant_id: uuid.UUID
    engine: AsyncEngine | None = None  # None: in the shared database
    read_only: bool = False  # while the content is moved to another database


# Set per request by get_current_user, and per task by the worker (app/db/router.py)
current_route: ContextVar[TenantRoute | None] = ContextVar("tenant_route", default=None)


class RoutedSession(Session):
    """Sends statements on content tables to the organization's own database.

    Everything else uses the shared database. One commit covers both, but it is not
    atomic across them: if one database fails in the middle of a commit, the other
    one may already have saved its part.
    """

    def get_bind(self, mapper=None, *, clause=None, bind=None, **kw):
        route = current_route.get()
        if bind is None and route and (route.engine or route.read_only):
            tables = tables_in(clause)
            if mapper is not None:
                tables.add(mapper.local_table.name)
            content = {name for name in tables if is_content(name)}
            if content:
                if route.read_only and (self._flushing or getattr(clause, "is_dml", False)):
                    raise TenantMovingException()
                if route.engine:
                    if content != tables:
                        raise RuntimeError(
                            "One query cannot use content and other tables together: "
                            + ", ".join(sorted(tables)),
                        )
                    return route.engine.sync_engine
        return super().get_bind(mapper=mapper, clause=clause, bind=bind, **kw)


# ─── Session Factory ──────────────────────────────────────────────────────────
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    sync_session_class=RoutedSession,
    expire_on_commit=False,  # Prevents lazy-loading issues after commit
    autoflush=False,
    autocommit=False,
)


# ─── Base Model ───────────────────────────────────────────────────────────────
class Base(DeclarativeBase):
    """All SQLAlchemy ORM models inherit from this Base.
    Import this in every model file.
    """



# ─── Session Dependency (FastAPI) ────────────────────────────────────────────
async def get_async_session():
    """FastAPI dependency that provides a scoped AsyncSession.
    Automatically commits on success and rolls back on exception.
    """
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
