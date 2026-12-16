"""Dedicated databases: saving the connection, and moving an organization.

  - dedicated_db_url is always stored encrypted and never returned by the API
  - The connection is tested before it is saved
  - Only the platform owner can move an organization
  - Only content moves (app/db/content.py); accounts and billing stay shared
"""

import asyncio
from datetime import datetime, timedelta, timezone
from uuid import UUID

from cryptography.fernet import Fernet
from loguru import logger
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.tenant_cache import clear_tenant_cache
from app.db.dedicated_schema import DatabaseNotUsable, claim_database, ensure_schema
from app.db.router import TenantDatabaseRouter, create_dedicated_engine, tenant_route
from app.db.session import AsyncSessionLocal
from app.db.session import engine as shared_engine
from app.models.billing_activity import BillingActivity
from app.models.dataset import Dataset, DatasetStatus
from app.models.report import Report, ReportStatus
from app.models.tenant import Tenant
from app.services.tenant_content import copy_content, count_rows, delete_content

# How long requests that are already running get to finish
SETTLE_SECONDS = 10


def _get_fernet() -> Fernet:
    """Build a Fernet cipher from the SECRET_KEY.
    Fernet = AES-128-CBC + HMAC-SHA256. Keys must be 32 bytes → base64-url.
    We derive a fixed 32-byte key from SECRET_KEY using its first 32 chars,
    then encode as urlsafe base64 — deterministic, no key rotation needed at this stage.
    """
    import base64

    raw = settings.SECRET_KEY.encode("utf-8")
    # Pad or truncate to exactly 32 bytes, then base64-url encode for Fernet
    key_bytes = (raw * 2)[:32]
    fernet_key = base64.urlsafe_b64encode(key_bytes)
    return Fernet(fernet_key)


def encrypt_db_url(plain_url: str) -> str:
    """Encrypt a database URL string. Returns a base64 token string."""
    f = _get_fernet()
    return f.encrypt(plain_url.encode("utf-8")).decode("utf-8")


def decrypt_db_url(encrypted_token: str) -> str:
    """Decrypt an encrypted DB URL token. Only called server-side."""
    f = _get_fernet()
    return f.decrypt(encrypted_token.encode("utf-8")).decode("utf-8")


async def save_dedicated_database(
    db: AsyncSession, tenant: Tenant, db_url: str,
) -> None:
    """Save a connection after testing it. This does not move the organization yet.

    An empty database has no tables and no data, so the organization stays on the
    shared database (status "pending") until start_move() is called.
    """
    if tenant.provisioning_status == "migrating":
        raise ValueError("The organization is being moved right now.")
    if tenant.db_connection_type == "dedicated":
        raise ValueError(
            "The organization already uses its own database. Move it back to the "
            "shared database first.",
        )
    ok, error, _ = await TenantDatabaseRouter.test_connection(db_url)
    if not ok:
        raise ValueError(f"Connection validation failed: {error}")

    tenant.dedicated_db_url = encrypt_db_url(db_url)  # Encrypted, never plain
    tenant.provisioning_status = "pending"
    tenant.provisioning_error = None
    await db.commit()


async def forget_dedicated_database(db: AsyncSession, tenant: Tenant) -> None:
    """Remove a saved connection that is not in use."""
    if tenant.db_connection_type == "dedicated" or tenant.provisioning_status == "migrating":
        raise ValueError(
            "The organization's data is in this database. Move it back to the shared "
            "database first.",
        )
    tenant.dedicated_db_url = None
    tenant.provisioning_status = "none"
    tenant.provisioning_error = None
    await db.commit()


# ─── Moving an organization ───────────────────────────────────────────────────
# start_move() makes the organization's content read-only and queues a worker task.
# run_move() copies the content, checks the copy, and only then switches over.


async def _unfinished_work(session: AsyncSession, tenant_id: UUID) -> int:
    """Files and reports that are being processed. Very old ones are stuck."""
    recent = datetime.now(timezone.utc) - timedelta(hours=1)
    datasets = await session.scalar(
        select(func.count(Dataset.id)).where(
            Dataset.tenant_id == tenant_id,
            Dataset.is_deleted == False,
            Dataset.status.in_([DatasetStatus.uploading, DatasetStatus.profiling]),
            Dataset.updated_at > recent,
        ),
    )
    reports = await session.scalar(
        select(func.count(Report.id)).where(
            Report.tenant_id == tenant_id,
            Report.is_deleted == False,
            Report.status.in_([ReportStatus.queued, ReportStatus.generating]),
            Report.updated_at > recent,
        ),
    )
    return (datasets or 0) + (reports or 0)


BUSY = (
    "Files or reports of this organization are being processed right now. "
    "Please try again in a few minutes."
)


async def start_move(db: AsyncSession, tenant: Tenant, actor_id: UUID) -> None:
    """Begin moving an organization to its own database, or back to the shared one."""
    from app.worker.tasks.tenancy_tasks import move_tenant_task

    if tenant.provisioning_status == "migrating":
        raise ValueError("The organization is being moved already.")
    if not tenant.dedicated_db_url:
        raise ValueError("Save a database connection first.")
    async with tenant_route(tenant.id, db):
        if await _unfinished_work(db, tenant.id):
            raise ValueError(BUSY)

    previous = tenant.provisioning_status
    tenant.provisioning_status = "migrating"
    tenant.provisioning_error = None
    await db.commit()
    try:
        move_tenant_task.delay(str(tenant.id), str(actor_id))
    except Exception as exc:
        logger.error(f"[MOVE] Not started for tenant {tenant.id}: {exc}")
        tenant.provisioning_status = previous
        await db.commit()
        raise ValueError(
            "The background worker cannot be reached, so nothing was changed.",
        ) from exc


async def cancel_move(db: AsyncSession, tenant: Tenant) -> None:
    """Stop a move that hangs. The worker never switches over a cancelled move."""
    if tenant.provisioning_status != "migrating":
        raise ValueError("The organization is not being moved.")
    tenant.provisioning_status = (
        "ready" if tenant.db_connection_type == "dedicated" else "pending"
    )
    await db.commit()


async def _remove_moved_content(
    source: AsyncEngine, target: AsyncEngine, tenant_id: UUID,
) -> None:
    """Empty the shared database after a move, if nothing is missing in the copy."""
    async with source.begin() as old, target.begin() as new:
        # Takes over what was saved in the last moment; newer data is kept
        await copy_content(old, new, tenant_id)
        before = await count_rows(old, tenant_id)
        after = await count_rows(new, tenant_id)
        if any(after[name] < count for name, count in before.items()):
            raise RuntimeError("The copy is not complete. The old data was kept.")
        await delete_content(old, tenant_id)


async def run_move(tenant_id: UUID, actor_id: UUID) -> str:
    """Copy, check, switch over. Returns the new status.

    Can be repeated at any time: it starts over, or finishes what is left to do.
    """
    from app.services.backups import create_backup

    async with AsyncSessionLocal() as db:
        tenant = await db.get(Tenant, tenant_id)
        if not tenant or not tenant.dedicated_db_url:
            return "nothing to do"
        own_engine = create_dedicated_engine(
            decrypt_db_url(tenant.dedicated_db_url), poolclass=NullPool,
        )
        to_own = tenant.db_connection_type != "dedicated"
        source, target = (
            (shared_engine, own_engine) if to_own else (own_engine, shared_engine)
        )
        try:
            if tenant.provisioning_status != "migrating":
                if tenant.provisioning_status == "ready" and not to_own:
                    # Switched over, but stopped before the old data was removed
                    await _remove_moved_content(shared_engine, own_engine, tenant_id)
                return tenant.provisioning_status

            # Requests that began before the content became read-only
            await asyncio.sleep(SETTLE_SECONDS)
            async with tenant_route(tenant_id, db):
                if await _unfinished_work(db, tenant_id):
                    raise DatabaseNotUsable(BUSY)
            await db.commit()  # do not keep a transaction open while copying

            if to_own:
                await claim_database(own_engine, tenant_id)
            else:
                await ensure_schema(own_engine)
            await create_backup(tenant_id, name="Before moving to another database")

            async with target.begin() as new:
                await delete_content(new, tenant_id)  # left over from an earlier try
                async with source.connect() as old:
                    skipped = await copy_content(
                        old, new, tenant_id, platform=None if to_own else new,
                    )
                    wanted = await count_rows(old, tenant_id) - skipped
                copied = await count_rows(new, tenant_id)
                if +copied != +wanted:
                    raise RuntimeError("The copy has a different number of rows.")

            switched = await db.execute(
                update(Tenant)
                .where(Tenant.id == tenant_id, Tenant.provisioning_status == "migrating")
                .values(
                    db_connection_type="dedicated" if to_own else "shared",
                    provisioning_status="ready" if to_own else "none",
                    provisioning_error=None,
                    dedicated_db_url=tenant.dedicated_db_url if to_own else None,
                )
                .execution_options(synchronize_session=False),
            )
            if switched.rowcount != 1:
                await db.rollback()
                return "cancelled"
            place = "its own database" if to_own else "the shared database"
            db.add(
                BillingActivity(
                    tenant_id=tenant_id,
                    event_type="tenant_provisioned" if to_own else "tenant_deprovisioned",
                    description=f"The organization's data was moved to {place}.",
                    metadata_json={
                        "actor_id": str(actor_id),
                        "rows": dict(+copied),
                        "rows_of_deleted_members_left_out": dict(+skipped),
                    },
                ),
            )
            await db.commit()
            await clear_tenant_cache(tenant_id, tenant.slug)
            logger.info(f"[MOVE] Tenant {tenant_id} now uses {place}: {dict(+copied)}")
        except Exception as exc:
            logger.exception(f"[MOVE] Tenant {tenant_id} was not moved")
            await db.rollback()
            friendly = isinstance(exc, DatabaseNotUsable)
            await db.execute(
                update(Tenant)
                .where(Tenant.id == tenant_id, Tenant.provisioning_status == "migrating")
                .values(
                    provisioning_status="failed" if to_own else "ready",
                    provisioning_error=(
                        str(exc) if friendly else f"{type(exc).__name__}: {exc}"[:300]
                    ),
                ),
            )
            await db.commit()
            return "failed"
        else:
            # The organization is working again. Requests that still used the old
            # database get a moment to finish, then their changes are taken over.
            await asyncio.sleep(SETTLE_SECONDS)
            if to_own:
                await _remove_moved_content(shared_engine, own_engine, tenant_id)
            return "ready" if to_own else "none"
        finally:
            await own_engine.dispose()
