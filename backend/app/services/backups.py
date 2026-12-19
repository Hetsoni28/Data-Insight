"""Backups of one organization's content: datasets, reports, dashboards, chats, …

Accounts, the team and billing are not part of it.

In the private "backups" bucket, per organization:

  <tenant>/<backup>.jsonl.gz        every row, one per line
  <tenant>/<backup>.files.json.gz   which files belong to the backup
  <tenant>/files/<sha256>           the files; backups share unchanged ones

The bucket is part of the same storage as the files themselves. So this protects
against deleted or damaged data, not against losing the whole storage account.
"""

import base64
import gzip
import hashlib
import json
import tempfile
import uuid
import zipfile
from collections import Counter
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from pathlib import PurePosixPath
from typing import cast

from loguru import logger
from sqlalchemy import Table, delete, select, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from app.core.config import settings
from app.core.storage import (
    BACKUPS_BUCKET,
    delete_file,
    download_file_bytes,
    ensure_private_bucket,
    is_missing_file_error,
    upload_file,
)
from app.db.router import tenant_route
from app.db.session import AsyncSessionLocal
from app.db.session import engine as shared_engine
from app.models.api_gateway import ApiRequestLog
from app.models.audit_log import AuditLog
from app.models.dataset import DatasetStatus
from app.models.report import ReportStatus
from app.models.storage import BackupStatus, StorageBackup
from app.models.tenant import Tenant
from app.models.workspace import Workspace
from app.services.quota_service import QuotaService
from app.services.tenant_content import (
    content_tables,
    count_rows,
    drop_dead_references,
    link_rows,
    read_rows,
    stored_files,
    write_rows,
)

FORMAT = 1
STALE_AFTER = timedelta(hours=3)
API_LOG_RETENTION_DAYS = 90
_RUNNING = (BackupStatus.pending, BackupStatus.in_progress, BackupStatus.restoring)


class BackupError(Exception):
    """Something the owner should read, e.g. that another backup is running."""


def _tenant_of(backup: StorageBackup) -> uuid.UUID:
    """The backup's organization. Deleting an organization clears it on its backups."""
    if backup.tenant_id is None:
        raise BackupError("This organization does not exist any more.")
    return backup.tenant_id


# ─── Rows as JSON ─────────────────────────────────────────────────────────────
def _encode(value):
    if isinstance(value, bytes):
        return base64.b64encode(value).decode()
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)  # UUID, Decimal


def _decode_row(table: Table, row: dict) -> dict:
    """The row for today's table: new columns are empty, removed ones are ignored."""
    decoded = {}
    for column in table.columns:
        if column.name not in row:
            default = column.default
            decoded[column.name] = (
                getattr(default, "arg", None) if default is not None and default.is_scalar else None
            )
            continue
        value = row[column.name]
        kind = column.type.python_type
        if value is not None and kind is uuid.UUID:
            value = uuid.UUID(value)
        elif value is not None and kind is datetime:
            value = datetime.fromisoformat(value)
        decoded[column.name] = value
    return decoded


def _read_lines(compressed: bytes) -> Iterator[dict]:
    # Only "\n" ends a line: other line breaks can be part of a text
    for line in gzip.decompress(compressed).split(b"\n"):
        if line:
            yield json.loads(line)


def _rows_path(backup: StorageBackup) -> str:
    return f"{backup.tenant_id}/{backup.id}.jsonl.gz"


def _index_path(backup: StorageBackup) -> str:
    return f"{backup.tenant_id}/{backup.id}.files.json.gz"


def _object_path(tenant_id: uuid.UUID, sha256: str) -> str:
    return f"{tenant_id}/files/{sha256}"


async def _file_index(backup: StorageBackup) -> list[dict]:
    raw = await download_file_bytes(BACKUPS_BUCKET, _index_path(backup))
    return json.loads(gzip.decompress(raw))


def _workspaces() -> Table:
    return cast(Table, Workspace.__table__)


# ─── Create ───────────────────────────────────────────────────────────────────
async def _latest(db: AsyncSession, tenant_id: uuid.UUID) -> StorageBackup | None:
    """The newest usable backup."""
    return await db.scalar(
        select(StorageBackup)
        .where(
            StorageBackup.tenant_id == tenant_id,
            StorageBackup.status == BackupStatus.completed,
            StorageBackup.file_path.is_not(None),
        )
        .order_by(StorageBackup.started_at.desc())
        .limit(1),
    )


async def _is_busy(db: AsyncSession, tenant_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(StorageBackup.id)
            .where(
                StorageBackup.tenant_id == tenant_id, StorageBackup.status.in_(_RUNNING),
            )
            .limit(1),
        ),
    )


async def request_backup(
    db: AsyncSession, tenant_id: uuid.UUID, name: str, *, is_automated: bool = False,
) -> StorageBackup:
    """Reserve a backup. Only one can run per organization."""
    await fail_stale_backups(db)
    # Two requests at the same moment: the second waits here and then sees the first
    await db.execute(select(Tenant.id).where(Tenant.id == tenant_id).with_for_update())
    if await _is_busy(db, tenant_id):
        await db.commit()
        raise BackupError("A backup of this organization is running already.")
    backup = StorageBackup(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        name=name[:255],
        type="full",
        status=BackupStatus.pending.value,
        is_automated=is_automated,
        retention_days=settings.BACKUP_RETENTION_DAYS,
        started_at=datetime.now(timezone.utc),
    )
    db.add(backup)
    await db.commit()
    return backup


async def create_backup(
    tenant_id: uuid.UUID, *, name: str, is_automated: bool = False,
) -> uuid.UUID:
    """Make a backup now."""
    async with AsyncSessionLocal() as db:
        backup = await request_backup(db, tenant_id, name, is_automated=is_automated)
    await run_backup(backup.id)
    return backup.id


async def run_backup(backup_id: uuid.UUID) -> None:
    """Do the work of a requested backup."""
    async with AsyncSessionLocal() as db:
        backup = await db.get(StorageBackup, backup_id)
        if not backup or backup.status not in (
            BackupStatus.pending, BackupStatus.in_progress,
        ):
            return
        backup.status = BackupStatus.in_progress.value
        await db.commit()
        try:
            tenant_id = _tenant_of(backup)
            await ensure_private_bucket(BACKUPS_BUCKET)
            async with tenant_route(tenant_id, db) as route:
                engine = (route and route.engine) or shared_engine
            previous = await _latest(db, tenant_id)
            known = {}
            if previous:
                known = {
                    (entry["bucket"], entry["path"], entry["version"]): entry
                    for entry in await _file_index(previous)
                }
            await db.commit()  # do not keep a transaction open while copying files

            rows, files, counts = await _collect_rows(engine, tenant_id)
            index, details = await _store_files(tenant_id, files, known)
            packed_index = gzip.compress(json.dumps(index).encode())
            await upload_file(
                BACKUPS_BUCKET, packed_index, _index_path(backup), "application/gzip",
            )
            await upload_file(BACKUPS_BUCKET, rows, _rows_path(backup), "application/gzip")

            backup.file_path = _rows_path(backup)
            backup.size_bytes = len(rows) + sum(entry["size"] for entry in index)
            backup.details = {**details, "rows": dict(counts)}
            backup.status = BackupStatus.completed.value
            backup.completed_at = datetime.now(timezone.utc)
            await db.commit()
        except Exception as exc:
            await db.rollback()
            await db.execute(
                update(StorageBackup)
                .where(StorageBackup.id == backup_id)
                .values(
                    status=BackupStatus.failed.value,
                    error_message=f"{type(exc).__name__}: {exc}"[:500],
                    completed_at=datetime.now(timezone.utc),
                ),
            )
            await db.commit()
            raise


async def _collect_rows(engine, tenant_id: uuid.UUID) -> tuple[bytes, dict, Counter]:
    """All rows (compressed), the files they use, and the number of rows."""
    counts: Counter = Counter()
    files: dict[tuple[str, str], str] = {}

    with tempfile.TemporaryFile() as buffer:
        with gzip.GzipFile(fileobj=buffer, mode="wb") as packed:

            def write(table: Table, rows: list[dict]) -> None:
                for row in rows:
                    line = json.dumps({"t": table.name, "r": row}, default=_encode)
                    packed.write(line.encode() + b"\n")
                    version = str(row.get("updated_at"))
                    for location in stored_files(table.name, row):
                        files[location] = version
                counts[table.name] += len(rows)

            head = {
                "format": FORMAT,
                "tenant_id": tenant_id,
                "created_at": datetime.now(timezone.utc),
            }
            packed.write(json.dumps(head, default=_encode).encode() + b"\n")

            async with shared_engine.connect() as conn:
                workspaces = _workspaces()
                async for rows in read_rows(conn, workspaces, tenant_id):
                    write(workspaces, rows)
            async with engine.connect() as conn:
                if conn.dialect.name == "postgresql":
                    # Every table as it was at the same moment
                    await conn.execution_options(isolation_level="REPEATABLE READ")
                for table in content_tables():
                    async for rows in read_rows(conn, table, tenant_id):
                        write(table, rows)
        buffer.seek(0)
        return buffer.read(), files, counts


async def _store_files(
    tenant_id: uuid.UUID, files: dict[tuple[str, str], str], known: dict,
) -> tuple[list[dict], dict]:
    """Copy new and changed files. `known` are the files of the previous backup."""
    index: list[dict] = []
    missing = 0
    stored = {entry["sha256"] for entry in known.values()}
    new_bytes = 0
    for (bucket, path), version in files.items():
        entry = known.get((bucket, path, version))
        if not entry:
            try:
                content = await download_file_bytes(bucket, path)
            except Exception as exc:
                if not is_missing_file_error(exc):
                    raise  # an incomplete backup must not look like a good one
                missing += 1
                continue
            sha256 = hashlib.sha256(content).hexdigest()
            entry = {
                "bucket": bucket,
                "path": path,
                "version": version,
                "sha256": sha256,
                "size": len(content),
            }
            if sha256 not in stored:
                await upload_file(
                    BACKUPS_BUCKET,
                    content,
                    _object_path(tenant_id, sha256),
                    "application/octet-stream",
                )
                stored.add(sha256)
                new_bytes += len(content)
        index.append(entry)
    return index, {
        "files": len(index),
        "new_bytes": new_bytes,
        # Files of deleted datasets, or files that were lost before this backup
        "missing_files": missing,
    }


# ─── Restore ──────────────────────────────────────────────────────────────────
async def check_restore(db: AsyncSession, backup: StorageBackup) -> None:
    """Raises BackupError when a backup cannot be restored now."""
    await fail_stale_backups(db)
    if backup.status != BackupStatus.completed or not backup.file_path:
        raise BackupError("Only a completed backup can be restored.")
    tenant = await db.get(Tenant, _tenant_of(backup))
    if not tenant or tenant.is_deleted:
        raise BackupError("This organization does not exist any more.")
    if tenant.provisioning_status == "migrating":
        raise BackupError("The organization's data is being moved right now.")
    if await _is_busy(db, tenant.id):
        raise BackupError("Another backup of this organization is running.")


async def run_restore(backup_id: uuid.UUID, actor_id: uuid.UUID) -> dict:
    """Bring back everything in a backup.

    Items in the backup get their old content. Items created later stay.
    """
    async with AsyncSessionLocal() as db:
        backup = await db.get(StorageBackup, backup_id)
        if not backup:
            raise BackupError("This backup does not exist any more.")
        tenant_id = backup.tenant_id  # for the audit log, also when the checks fail
        error = None
        summary: dict = {}
        try:
            await check_restore(db, backup)
            tenant_id = _tenant_of(backup)
            rows_path = backup.file_path
            if not rows_path:
                raise BackupError("Only a completed backup can be restored.")
            # So the restore itself can be undone
            await create_backup(tenant_id, name=f"Before restoring: {backup.name}")
            backup.status = BackupStatus.restoring.value
            await db.commit()

            async with tenant_route(tenant_id, db) as route:
                engine = (route and route.engine) or shared_engine
                await db.commit()
                files = await _restore_files(backup)
                packed = await download_file_bytes(BACKUPS_BUCKET, rows_path)
                summary = await _restore_rows(engine, tenant_id, packed)
                summary["files_restored"] = files
                await QuotaService(db).recount_storage(tenant_id)
        except Exception as exc:
            await db.rollback()
            error = exc

        details = await db.scalar(
            select(StorageBackup.details).where(StorageBackup.id == backup_id),
        )
        if not error:
            details = {
                **(details or {}),
                "last_restored_at": datetime.now(timezone.utc).isoformat(),
                "last_restore": summary,
            }
        await db.execute(
            update(StorageBackup)
            .where(StorageBackup.id == backup_id)
            .values(
                status=BackupStatus.completed.value,  # the backup itself is still fine
                details=details,
                error_message=(
                    f"Restoring failed. {type(error).__name__}: {error}"[:500]
                    if error
                    else None
                ),
            ),
        )
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                user_id=actor_id,
                action="backup.restored",
                resource_type="backup",
                resource_id=str(backup_id),
                module="storage",
                severity="warning",
                status="failure" if error else "success",
                extra_metadata=summary,
            ),
        )
        await db.commit()
        if error:
            raise error
        return summary


async def _restore_files(backup: StorageBackup) -> int:
    restored = 0
    for entry in await _file_index(backup):
        try:
            current = await download_file_bytes(entry["bucket"], entry["path"])
            if hashlib.sha256(current).hexdigest() == entry["sha256"]:
                continue
        except Exception as exc:
            if not is_missing_file_error(exc):
                raise
        content = await download_file_bytes(
            BACKUPS_BUCKET, _object_path(_tenant_of(backup), entry["sha256"]),
        )
        await upload_file(entry["bucket"], content, entry["path"])
        restored += 1
    return restored


def _interrupted(table: Table, row: dict) -> dict:
    """Work that was running during the backup will never finish."""
    unfinished = {
        "datasets": (DatasetStatus.uploading, DatasetStatus.profiling),
        "reports": (ReportStatus.queued, ReportStatus.generating),
    }.get(table.name, ())
    if row.get("status") in unfinished:
        message = "This was still being processed when the backup was made."
        return {**row, "status": "error", "error_message": message}
    return row


async def _keep_switched_off(
    conn: AsyncConnection, table: Table, rows: list[dict],
) -> list[dict]:
    """A public link or schedule that was removed must not start working again."""
    if table.name not in ("dataset_share_links", "report_schedules"):
        return rows
    active = set(
        (
            await conn.scalars(
                select(table.c.id).where(
                    table.c.id.in_([row["id"] for row in rows]), table.c.is_active == True,
                ),
            )
        ).all(),
    )
    return [
        {**row, "is_active": bool(row["is_active"]) and row["id"] in active} for row in rows
    ]


async def _restore_rows(engine, tenant_id: uuid.UUID, packed: bytes) -> dict:
    lines = _read_lines(packed)
    head = next(lines)
    if head.get("format") != FORMAT or head.get("tenant_id") != str(tenant_id):
        raise BackupError("This file is not a backup of this organization.")

    tables = {table.name: table for table in content_tables()}
    tables["workspaces"] = _workspaces()
    by_table: dict[str, list[dict]] = {name: [] for name in tables}
    for line in lines:
        if line["t"] in tables:
            by_table[line["t"]].append(_decode_row(tables[line["t"]], line["r"]))

    restored: Counter = Counter()
    skipped: Counter = Counter()
    # Workspaces are always in the shared database, and content refers to them
    async with shared_engine.begin() as platform:
        await _restore_table(
            platform, platform, tables["workspaces"], by_table, restored, skipped,
        )
    async with shared_engine.connect() as platform, engine.begin() as conn:
        for table in content_tables():
            await _restore_table(conn, platform, table, by_table, restored, skipped)
    return {"rows_restored": dict(+restored), "rows_left_out": dict(+skipped)}


async def _restore_table(
    conn: AsyncConnection,
    platform: AsyncConnection,
    table: Table,
    by_table: dict[str, list[dict]],
    restored: Counter,
    skipped: Counter,
) -> None:
    links: dict = {}
    everything = by_table[table.name]
    for start in range(0, len(everything), 100):
        rows = [_interrupted(table, row) for row in everything[start:start + 100]]
        rows = await _keep_switched_off(conn, table, rows)
        usable = await drop_dead_references(conn, table, rows, platform)
        links |= await write_rows(conn, table, usable, overwrite=True)
        restored[table.name] += len(usable)
        skipped[table.name] += len(rows) - len(usable)
    if links:
        await link_rows(conn, table, links)


# ─── Download ─────────────────────────────────────────────────────────────────
async def write_zip(backup: StorageBackup, target) -> None:
    """The whole backup as a normal ZIP file: rows as JSON, and the files."""
    if not backup.file_path:
        raise BackupError("Only a completed backup can be downloaded.")
    tables: dict[str, list[dict]] = {}
    lines = _read_lines(await download_file_bytes(BACKUPS_BUCKET, backup.file_path))
    next(lines)
    for line in lines:
        tables.setdefault(line["t"], []).append(line["r"])
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, rows in tables.items():
            archive.writestr(
                f"data/{name}.json", json.dumps(rows, ensure_ascii=False, indent=1),
            )
        for entry in await _file_index(backup):
            # No surprising places when the ZIP is unpacked
            parts = [
                part
                for part in PurePosixPath(entry["path"]).parts
                if part not in ("/", "..", ".")
            ]
            archive.writestr(
                "/".join(["files", entry["bucket"], *parts]),
                await download_file_bytes(
                    BACKUPS_BUCKET, _object_path(_tenant_of(backup), entry["sha256"]),
                ),
            )


# ─── Housekeeping ─────────────────────────────────────────────────────────────
async def fail_stale_backups(db: AsyncSession) -> None:
    """A backup whose worker was stopped would block the next ones forever."""
    before = datetime.now(timezone.utc) - STALE_AFTER
    await db.execute(
        update(StorageBackup)
        .where(
            StorageBackup.started_at < before,
            StorageBackup.status.in_([BackupStatus.pending, BackupStatus.in_progress]),
        )
        .values(
            status=BackupStatus.failed.value,
            error_message="The backup was interrupted.",
            completed_at=datetime.now(timezone.utc),
        )
        .execution_options(synchronize_session=False),
    )
    await db.commit()


async def delete_backup(db: AsyncSession, backup: StorageBackup) -> None:
    """Delete a backup and the files that no other backup needs."""
    tenant_id, has_files = backup.tenant_id, bool(backup.file_path)
    rows_path, index_path = _rows_path(backup), _index_path(backup)
    unused: set[str] = set()
    if has_files:
        unused = {entry["sha256"] for entry in await _file_index(backup)}
        others = await db.scalars(
            select(StorageBackup).where(
                StorageBackup.tenant_id == tenant_id,
                StorageBackup.id != backup.id,
                StorageBackup.file_path.is_not(None),
            ),
        )
        for other in others.all():
            unused -= {entry["sha256"] for entry in await _file_index(other)}

    await db.execute(
        delete(StorageBackup)
        .where(StorageBackup.id == backup.id)
        .execution_options(synchronize_session=False),
    )
    await db.commit()
    if has_files:
        # Without its organization the shared files' paths are unknown; they stay
        if tenant_id is not None:
            for sha256 in unused:
                await delete_file(BACKUPS_BUCKET, _object_path(tenant_id, sha256))
        await delete_file(BACKUPS_BUCKET, rows_path)
        await delete_file(BACKUPS_BUCKET, index_path)


async def delete_old_backups(db: AsyncSession, tenant_id: uuid.UUID) -> int:
    """Delete backups past their retention time. The newest good one always stays."""
    if await _is_busy(db, tenant_id):
        return 0  # it may be reusing files of an old one; the next night is fine
    newest = await _latest(db, tenant_id)
    backups = await db.scalars(
        select(StorageBackup).where(StorageBackup.tenant_id == tenant_id),
    )
    now = datetime.now(timezone.utc)
    deleted = 0
    for backup in backups.all():
        started = backup.started_at or now
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        if started >= now - timedelta(days=backup.retention_days):
            continue
        if newest and backup.id == newest.id:
            continue
        await delete_backup(db, backup)
        deleted += 1
    return deleted


async def tenants_to_back_up(db: AsyncSession) -> list[uuid.UUID]:
    """Organizations that have any content."""
    tenant_ids = await db.scalars(select(Tenant.id).where(Tenant.is_deleted == False))
    result = []
    for tenant_id in tenant_ids.all():
        try:
            async with tenant_route(tenant_id, db) as route:
                engine = (route and route.engine) or shared_engine
                async with engine.connect() as conn:
                    if +(await count_rows(conn, tenant_id)):
                        result.append(tenant_id)
        except Exception as exc:
            logger.error(f"[Backup] Database of {tenant_id} not reachable: {exc}")
            result.append(tenant_id)  # so that a failed backup shows up in the list
    return result


async def delete_old_api_logs(db: AsyncSession) -> None:
    before = datetime.now(timezone.utc) - timedelta(days=API_LOG_RETENTION_DAYS)
    await db.execute(
        delete(ApiRequestLog)
        .where(ApiRequestLog.created_at < before)
        .execution_options(synchronize_session=False),
    )
    await db.commit()
