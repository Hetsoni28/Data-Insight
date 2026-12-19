"""Daily and manual backups (see app/services/backups.py)."""

import asyncio
import uuid
from datetime import datetime, timezone

from loguru import logger
from sqlalchemy import select

from app.worker.celery_app import celery_app


@celery_app.task(name="app.worker.tasks.backup_tasks.run_backup")
def run_backup_task(backup_id: str):
    from app.services.backups import run_backup

    asyncio.run(run_backup(uuid.UUID(backup_id)))


@celery_app.task(name="app.worker.tasks.backup_tasks.restore_backup")
def restore_backup_task(backup_id: str, actor_id: str):
    from app.services.backups import run_restore

    asyncio.run(run_restore(uuid.UUID(backup_id), uuid.UUID(actor_id)))


@celery_app.task(name="app.worker.tasks.backup_tasks.daily_backup")
def daily_backup_task(tenant_id: str):
    asyncio.run(_daily_backup(uuid.UUID(tenant_id)))


async def _daily_backup(tenant_id: uuid.UUID) -> None:
    from app.db.session import AsyncSessionLocal
    from app.services.backups import create_backup, delete_old_backups

    name = f"Daily backup {datetime.now(timezone.utc):%Y-%m-%d}"
    await create_backup(tenant_id, name=name, is_automated=True)
    async with AsyncSessionLocal() as db:
        await delete_old_backups(db, tenant_id)


async def _plan_day() -> list[uuid.UUID]:
    from app.db.session import AsyncSessionLocal, engine
    from app.models.storage import StorageBackup
    from app.models.tenant import Tenant
    from app.services.backups import (
        delete_old_api_logs,
        delete_old_backups,
        fail_stale_backups,
        tenants_to_back_up,
    )
    from app.services.tenant_content import count_rows
    from app.worker.tasks.tenancy_tasks import move_tenant_task

    async with AsyncSessionLocal() as db:
        await fail_stale_backups(db)
        await delete_old_api_logs(db)
        todo = await tenants_to_back_up(db)

        # Organizations without a new backup still lose their expired ones
        with_backups = await db.scalars(select(StorageBackup.tenant_id).distinct())
        for tenant_id in {t for t in with_backups.all() if t is not None} - set(todo):
            await delete_old_backups(db, tenant_id)

        # Finish moves that stopped before the old data was removed
        moved = await db.scalars(
            select(Tenant.id).where(
                Tenant.db_connection_type == "dedicated",
                Tenant.provisioning_status == "ready",
            ),
        )
        for tenant_id in moved.all():
            async with engine.connect() as conn:
                left_behind = +(await count_rows(conn, tenant_id))
            if left_behind:
                move_tenant_task.delay(str(tenant_id), str(tenant_id))
    return todo


@celery_app.task(name="app.worker.tasks.backup_tasks.start_daily_backups")
def start_daily_backups():
    """Runs every night. Every organization is its own task, so one failure does not
    stop the others.
    """
    todo = asyncio.run(_plan_day())
    for tenant_id in todo:
        daily_backup_task.delay(str(tenant_id))
    logger.info(f"[Backup] {len(todo)} daily backups queued")
