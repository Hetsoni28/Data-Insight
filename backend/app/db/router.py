"""Finds the database that holds an organization's content.

Organizations on the shared database need nothing special. For an organization
with its own database, the route set here makes every session (app/db/session.py)
send the content tables there.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import TypeVar

from loguru import logger
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.db.session import (
    AsyncSessionLocal as SharedAsyncSessionLocal,
)
from app.db.session import (
    TenantRoute,
    check_idle_connections,
    current_route,
    is_celery,
)
from app.db.session import (
    engine as shared_engine,
)

T = TypeVar("T")

# How long owner statistics wait for one dedicated database
STATISTICS_TIMEOUT_SECONDS = 10


def normalize_db_url(url: str) -> str:
    """Normalize database connection string to asyncpg driver."""
    url = url.strip()
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+asyncpg://", 1)
    if url.startswith("postgresql://") and not url.startswith("postgresql+asyncpg://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


def create_dedicated_engine(db_url: str, **options) -> AsyncEngine:
    """An engine for a connection string as providers such as Supabase show it."""
    url = make_url(normalize_db_url(db_url))
    if url.get_backend_name() != "postgresql":
        return create_async_engine(url, **options)

    # libpq options that asyncpg does not know, or calls differently
    ssl_mode = url.query.get("sslmode")
    url = url.difference_update_query(
        ["sslmode", "channel_binding", "pgbouncer", "connect_timeout"],
    )
    connect_args = {
        "timeout": 10,
        # Connection poolers (PgBouncer, Supabase port 6543) hand out a different
        # connection per transaction, so prepared statements cannot be reused.
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
        "prepared_statement_name_func": lambda: f"__asyncpg_{uuid.uuid4()}__",
    }
    if ssl_mode:
        connect_args["ssl"] = ssl_mode
    return create_async_engine(url, connect_args=connect_args, **options)


class TenantDatabaseRouter:
    """Manages dynamic connection pools for shared and dedicated tenant databases."""

    _instance: TenantDatabaseRouter | None = None

    def __init__(self):
        # Keyed by tenant_id; the URL is kept to notice when it changes
        self._dedicated_engines: dict[str, AsyncEngine] = {}
        self._engine_urls: dict[str, str] = {}
        self._schema_checked: set[str] = set()

    @classmethod
    def get_instance(cls) -> TenantDatabaseRouter:
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def _build_engine(self, db_url: str) -> AsyncEngine:
        """Create an engine for a dedicated tenant database."""
        if "://" not in db_url:  # stored encrypted
            from app.services.provisioning import decrypt_db_url

            db_url = decrypt_db_url(db_url)
        if is_celery or "sqlite" in db_url:  # see app/db/session.py
            return create_dedicated_engine(db_url, poolclass=NullPool)
        engine = create_dedicated_engine(
            db_url, pool_size=3, max_overflow=2, pool_recycle=1800, pool_timeout=30,
        )
        check_idle_connections(engine)
        return engine

    async def get_engine_for_tenant(
        self, tenant_id: uuid.UUID | None, dedicated_url: str | None = None,
    ) -> AsyncEngine:
        """Retrieve the dedicated engine for a tenant or fall back to shared engine."""
        if not tenant_id or not dedicated_url:
            return shared_engine

        key = str(tenant_id)
        engine = self._dedicated_engines.get(key)
        if engine is not None and self._engine_urls.get(key) == dedicated_url:
            return engine

        if engine is not None:
            await self.evict_tenant_engine(tenant_id)
        # Nothing is awaited from here on, so two requests cannot both create one
        if key not in self._dedicated_engines:
            logger.info(f"[DB Router] New connection pool for tenant {tenant_id}")
            self._dedicated_engines[key] = self._build_engine(dedicated_url)
            self._engine_urls[key] = dedicated_url
        return self._dedicated_engines[key]

    async def get_sessionmaker_for_tenant(
        self, tenant_id: uuid.UUID | None, dedicated_url: str | None = None,
    ) -> async_sessionmaker[AsyncSession]:
        """A session factory for only the tenant's database, e.g. for maintenance."""
        if not tenant_id or not dedicated_url:
            return SharedAsyncSessionLocal
        engine = await self.get_engine_for_tenant(tenant_id, dedicated_url)
        return async_sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)

    async def update_schema_once(self, tenant_id: uuid.UUID, engine: AsyncEngine) -> None:
        """After an update of the app, its new columns must also exist here."""
        from app.db.dedicated_schema import ensure_schema

        key = str(tenant_id)
        if key in self._schema_checked:
            return
        try:
            await ensure_schema(engine)
            self._schema_checked.add(key)
        except Exception as exc:
            # Tried again with the next request; most queries work regardless
            logger.error(f"[DB Router] Schema check for tenant {tenant_id} failed: {exc}")

    async def evict_tenant_engine(self, tenant_id: uuid.UUID) -> None:
        """Dispose and evict a dedicated tenant's connection pool from cache."""
        engine = self._dedicated_engines.pop(str(tenant_id), None)
        self._engine_urls.pop(str(tenant_id), None)
        self._schema_checked.discard(str(tenant_id))
        if engine:
            logger.info(f"[DB Router] Closing connection pool of tenant {tenant_id}")
            await engine.dispose()

    async def dispose_all(self) -> None:
        """Dispose all dedicated engines on server shutdown."""
        engines = dict(self._dedicated_engines)
        self._dedicated_engines.clear()
        self._engine_urls.clear()
        for key, engine in engines.items():
            try:
                await engine.dispose()
            except Exception as e:
                logger.warning(f"[DB Router] Error disposing engine for {key}: {e}")

    @staticmethod
    async def test_connection(db_url: str) -> tuple[bool, str | None, float]:
        """Test reachability and measure query latency for a dedicated database connection.
        Returns: (success: bool, error_message: str | None, latency_ms: float)
        """
        start_time = time.perf_counter()
        test_engine = None
        try:
            test_engine = create_dedicated_engine(db_url, poolclass=NullPool)
            async with test_engine.connect() as conn:
                alive = (await conn.execute(text("SELECT 1 AS alive"))).scalar()
            error = None if alive == 1 else "Database test query returned unexpected result."
        except Exception as e:
            error = str(e) or type(e).__name__
        finally:
            if test_engine is not None:
                await test_engine.dispose()
        latency_ms = round((time.perf_counter() - start_time) * 1000.0, 2)
        return error is None, error, latency_ms


# Global Router instance
db_router = TenantDatabaseRouter.get_instance()


# ─── Routes ───────────────────────────────────────────────────────────────────
def route_columns() -> tuple:
    """What route_from_row needs to know about an organization."""
    from app.models.tenant import Tenant

    return Tenant.db_connection_type, Tenant.dedicated_db_url, Tenant.provisioning_status


async def load_route(db: AsyncSession, tenant_id: uuid.UUID | None) -> TenantRoute | None:
    """Look up where an organization's content is.

    Always reads the database instead of a cache: with an outdated answer, new data
    would be saved in the database that the organization has just left.
    """
    from app.models.tenant import Tenant

    if not tenant_id:
        return None
    query = select(*route_columns()).where(Tenant.id == tenant_id)
    row = (await db.execute(query)).first()
    return await route_from_row(tenant_id, row) if row else None


async def route_from_row(tenant_id: uuid.UUID, row) -> TenantRoute:
    """The route for a row with the route_columns of an organization."""
    engine = None
    if row.db_connection_type == "dedicated" and row.dedicated_db_url:
        engine = await db_router.get_engine_for_tenant(tenant_id, row.dedicated_db_url)
        await db_router.update_schema_once(tenant_id, engine)
    return TenantRoute(
        tenant_id, engine, read_only=row.provisioning_status == "migrating",
    )


@asynccontextmanager
async def tenant_route(
    tenant_id: uuid.UUID | None, db: AsyncSession | None = None,
) -> AsyncGenerator[TenantRoute | None, None]:
    """Work with one organization's content, e.g. in owner endpoints or the worker."""
    if db is not None:
        route = await load_route(db, tenant_id)
    else:
        async with SharedAsyncSessionLocal() as own_session:
            route = await load_route(own_session, tenant_id)
    token = current_route.set(route)
    try:
        yield route
    finally:
        current_route.reset(token)


async def dedicated_tenant_ids(db: AsyncSession) -> list[uuid.UUID]:
    """Organizations whose content is not in the shared database."""
    from app.models.tenant import Tenant

    return list(
        (
            await db.scalars(
                select(Tenant.id).where(
                    Tenant.db_connection_type == "dedicated",
                    Tenant.dedicated_db_url.is_not(None),
                    Tenant.is_deleted == False,
                ),
            )
        ).all(),
    )


async def from_dedicated_databases(
    db: AsyncSession, read: Callable[[AsyncSession], Awaitable[T]],
) -> dict[uuid.UUID, T]:
    """Run `read` once for every organization with its own database.

    For statistics: a database that does not answer is left out of the result.
    """

    async def one(tenant_id: uuid.UUID) -> T:
        async with (
            SharedAsyncSessionLocal() as session,
            tenant_route(tenant_id, session),
        ):
            return await read(session)

    results: dict[uuid.UUID, T] = {}
    for tenant_id in await dedicated_tenant_ids(db):
        try:
            results[tenant_id] = await asyncio.wait_for(
                one(tenant_id), STATISTICS_TIMEOUT_SECONDS,
            )
        except Exception as exc:
            logger.warning(
                f"[DB Router] No statistics from the database of {tenant_id}: "
                f"{type(exc).__name__}",
            )
    return results


async def sum_everywhere(db: AsyncSession, statement) -> int:
    """The sum of a one-number statement over the shared and all dedicated databases."""
    total = await db.scalar(statement) or 0
    others = await from_dedicated_databases(db, lambda session: session.scalar(statement))
    return int(total + sum(value or 0 for value in others.values()))
