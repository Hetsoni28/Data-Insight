import asyncio
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from fastapi.responses import FileResponse
from loguru import logger
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask

from app.api.deps import get_db, require_owner
from app.core.config import settings
from app.db.router import from_dedicated_databases, sum_everywhere
from app.models.audit_log import AuditLog
from app.models.dataset import Dataset
from app.models.storage import (
    StorageActivityLog,
    StorageBackup,
    StorageBucket,
    StorageFile,
)
from app.models.tenant import Tenant
from app.models.user import User
from app.services.backups import (
    BackupError,
    check_restore,
    delete_backup,
    request_backup,
    write_zip,
)
from app.services.platform_stats import iso, per_day
from app.worker.tasks.backup_tasks import restore_backup_task, run_backup_task

router = APIRouter(prefix="", tags=["owner-storage"])


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """What is stored: the organizations' datasets, other files and backups."""
    dataset_exists = Dataset.is_deleted == False
    datasets = await sum_everywhere(db, select(func.count(Dataset.id)).where(dataset_exists))
    dataset_bytes = await sum_everywhere(
        db, select(func.sum(Dataset.file_size_bytes)).where(dataset_exists),
    )
    categories = (
        await db.execute(
            select(
                StorageFile.category,
                func.count(StorageFile.id),
                func.sum(StorageFile.file_size_bytes),
                func.sum(case((StorageFile.is_public == True, 1), else_=0)),
            )
            .where(StorageFile.deleted_at.is_(None))
            .group_by(StorageFile.category),
        )
    ).all()
    backups, backup_bytes = (
        await db.execute(
            select(func.count(StorageBackup.id), func.sum(StorageBackup.size_bytes)).where(
                StorageBackup.status == "completed",
            ),
        )
    ).one()
    file_bytes = sum(int(size or 0) for _category, _count, size, _public in categories)
    total = dataset_bytes + file_bytes + int(backup_bytes or 0)
    return {
        "total_bytes": total,
        "monthly_cost_usd": round(total / 1024**3 * settings.STORAGE_COST_PER_GB, 2),
        "cost_per_gb": settings.STORAGE_COST_PER_GB,
        "datasets": {"count": datasets, "bytes": dataset_bytes},
        "files": {
            "count": sum(count for _category, count, _size, _public in categories),
            "bytes": file_bytes,
            "public": sum(int(public or 0) for *_rest, public in categories),
        },
        "backups": {"count": backups, "bytes": int(backup_bytes or 0)},
    }


@router.get("/analytics")
async def get_analytics(
    days: int = Query(30, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """How the datasets and files that exist today grew, day by day."""
    async def datasets(session: AsyncSession) -> list[dict]:
        return await per_day(
            session, Dataset.created_at, days,
            {"bytes": func.sum(Dataset.file_size_bytes)}, Dataset.is_deleted == False,
        )

    parts = [
        await datasets(db),
        *(await from_dedicated_databases(db, datasets)).values(),
        await per_day(
            db, StorageFile.created_at, days,
            {"bytes": func.sum(StorageFile.file_size_bytes)}, StorageFile.deleted_at.is_(None),
        ),
    ]
    added = [
        {"date": same_day[0]["date"], "added_bytes": int(sum(d["bytes"] for d in same_day))}
        for same_day in zip(*parts, strict=True)
    ]
    now = await sum_everywhere(
        db, select(func.sum(Dataset.file_size_bytes)).where(Dataset.is_deleted == False),
    ) + int(
        await db.scalar(
            select(func.sum(StorageFile.file_size_bytes)).where(StorageFile.deleted_at.is_(None)),
        )
        or 0,
    )
    total = now - sum(day["added_bytes"] for day in added)  # what existed before
    for day in added:
        total += day["added_bytes"]
        day["total_bytes"] = total
    return {"data": added}


@router.get("/organizations")
async def get_organization_storage(
    limit: int = Query(200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get storage usage grouped by tenant."""
    # An organization's storage is its datasets plus any other stored files
    used_bytes_expr = func.coalesce(
        func.sum(StorageFile.file_size_bytes), 0,
    ) + func.coalesce(Tenant.current_storage_bytes, 0)
    datasets_sq = (
        select(func.count(Dataset.id))
        .where(Dataset.tenant_id == Tenant.id, Dataset.is_deleted == False)
        .correlate(Tenant)
        .scalar_subquery()
    )
    query = (
        select(
            Tenant.id,
            Tenant.name,
            Tenant.max_storage_gb,
            used_bytes_expr.label("used_bytes"),
            (func.count(StorageFile.id) + datasets_sq).label("file_count"),
        )
        .outerjoin(
            StorageFile,
            and_(Tenant.id == StorageFile.tenant_id, StorageFile.deleted_at.is_(None)),
        )
        .where(Tenant.is_deleted == False)
        .group_by(Tenant.id)
        .order_by(desc("used_bytes"))
        .limit(limit)
    )
    result = await db.execute(query)

    # Organizations with their own database are counted there
    dedicated_datasets = await from_dedicated_databases(
        db,
        lambda session: session.scalar(
            select(func.count(Dataset.id)).where(Dataset.is_deleted == False),
        ),
    )

    orgs = []
    for row in result.all():
        used_bytes = int(row.used_bytes or 0)
        used_gb = used_bytes / (1024**3)
        max_gb = float(row.max_storage_gb or 5)
        percent_used = (used_gb / max_gb) * 100 if max_gb > 0 else 0

        orgs.append(
            {
                "id": str(row.id),
                "name": row.name,
                "used_bytes": used_bytes,
                "max_storage_gb": max_gb,
                "file_count": row.file_count + (dedicated_datasets.get(row.id) or 0),
                "percent_used": round(percent_used, 1),
            },
        )

    return {"organizations": orgs}


@router.get("/buckets")
async def get_buckets(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get all storage buckets and their stats."""
    query = (
        select(
            StorageBucket,
            func.count(StorageFile.id).label("file_count"),
            func.sum(StorageFile.file_size_bytes).label("total_bytes"),
        )
        .outerjoin(
            StorageFile,
            and_(
                StorageBucket.id == StorageFile.bucket_id,
                StorageFile.deleted_at.is_(None),
            ),
        )
        .group_by(StorageBucket.id)
        .order_by(StorageBucket.name)
    )
    result = await db.execute(query)

    buckets = []
    for bucket, count, size in result.all():
        buckets.append(
            {
                "id": str(bucket.id),
                "name": bucket.name,
                "type": bucket.bucket_type,
                "is_public": bucket.is_public,
                "file_count": count or 0,
                "total_bytes": int(size or 0),
                "created_at": iso(bucket.created_at),
            },
        )

    return {"buckets": buckets}


@router.get("/files")
async def get_files(
    q: str | None = None,
    bucket_id: uuid.UUID | None = None,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get file explorer data."""
    query = (
        select(
            StorageFile,
            StorageBucket.name.label("bucket_name"),
            Tenant.name.label("tenant_name"),
        )
        .outerjoin(StorageBucket, StorageFile.bucket_id == StorageBucket.id)
        .outerjoin(Tenant, StorageFile.tenant_id == Tenant.id)
        .where(StorageFile.deleted_at.is_(None))
    )

    if q and q.strip():
        search_pattern = f"%{q.strip()}%"
        query = query.where(
            or_(
                StorageFile.file_name.ilike(search_pattern),
                StorageFile.file_type.ilike(search_pattern),
                StorageBucket.name.ilike(search_pattern),
                Tenant.name.ilike(search_pattern),
            ),
        )
    if bucket_id:
        query = query.where(StorageFile.bucket_id == bucket_id)

    total = await db.scalar(query.with_only_columns(func.count(StorageFile.id))) or 0
    result = await db.execute(
        query.order_by(desc(StorageFile.created_at)).limit(limit).offset(offset),
    )

    files = []
    for row in result.all():
        f = row.StorageFile
        files.append(
            {
                "id": str(f.id),
                "file_name": f.file_name,
                "file_type": f.file_type,
                "category": f.category,
                "size_bytes": int(f.file_size_bytes or 0),
                "is_public": f.is_public,
                "bucket_name": row.bucket_name,
                "tenant_name": row.tenant_name,
                "created_at": iso(f.created_at),
            },
        )

    return {"files": files, "total": total}


@router.get("/backups")
async def get_backups(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get backup center status."""
    result = await db.execute(
        select(StorageBackup, Tenant.name)
        .outerjoin(Tenant, StorageBackup.tenant_id == Tenant.id)
        .order_by(desc(StorageBackup.started_at))
        .limit(limit)
        .offset(offset),
    )
    backups = result.all()

    return {
        "backups": [
            {
                "id": str(b.id),
                "name": b.name,
                "type": b.type,
                "status": b.status,
                "size_bytes": int(b.size_bytes or 0),
                "is_automated": b.is_automated,
                "created_at": iso(b.started_at),
                "completed_at": iso(b.completed_at),
                "tenant_id": str(b.tenant_id) if b.tenant_id else None,
                "tenant_name": tenant_name,
                "error_message": b.error_message,
                "details": b.details,
                "can_restore": b.status == "completed" and bool(b.file_path),
            }
            for b, tenant_name in backups
        ],
        "total": await db.scalar(select(func.count(StorageBackup.id))) or 0,
        "retention_days": settings.BACKUP_RETENTION_DAYS,
    }


class BackupRequest(BaseModel):
    tenant_id: uuid.UUID


async def _backup_or_404(db: AsyncSession, backup_id: uuid.UUID) -> StorageBackup:
    backup = await db.get(StorageBackup, backup_id)
    if not backup:
        raise HTTPException(status_code=404, detail="Backup not found.")
    return backup


def _log_backup(db: AsyncSession, owner: User, backup: StorageBackup, action: str) -> None:
    db.add(
        AuditLog(
            tenant_id=backup.tenant_id,
            user_id=owner.id,
            action=action,
            resource_type="backup",
            resource_id=str(backup.id),
            module="storage",
        ),
    )


NO_WORKER = "The background worker cannot be reached, so nothing was started."


@router.post("/backups", status_code=202)
async def start_backup(
    body: BackupRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Back up one organization now, in the background."""
    tenant = await db.get(Tenant, body.tenant_id)
    if not tenant or tenant.is_deleted:
        raise HTTPException(status_code=404, detail="Organization not found.")
    name = f"Manual backup {datetime.now(timezone.utc):%Y-%m-%d %H:%M}"
    try:
        backup = await request_backup(db, body.tenant_id, name)
    except BackupError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    try:
        run_backup_task.delay(str(backup.id))
    except Exception as exc:
        logger.error(f"[Backup] Not started: {exc}")
        await db.delete(backup)
        await db.commit()
        raise HTTPException(status_code=503, detail=NO_WORKER)
    _log_backup(db, current_user, backup, "backup.started")
    await db.commit()
    return {"id": str(backup.id), "status": "pending"}


@router.post("/backups/{backup_id}/restore", status_code=202)
async def restore_backup(
    backup_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Restore a backup in the background. The current state is backed up first."""
    backup = await _backup_or_404(db, backup_id)
    try:
        await check_restore(db, backup)
    except BackupError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    try:
        restore_backup_task.delay(str(backup.id), str(current_user.id))
    except Exception as exc:
        logger.error(f"[Backup] Restore not started: {exc}")
        raise HTTPException(status_code=503, detail=NO_WORKER)
    _log_backup(db, current_user, backup, "backup.restore_started")
    await db.commit()
    return {"id": str(backup.id), "status": "restoring"}


@router.get("/backups/{backup_id}/download")
async def download_backup(
    backup_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """A ZIP file with the data as JSON, and the files."""
    backup = await _backup_or_404(db, backup_id)
    if backup.status != "completed" or not backup.file_path:
        raise HTTPException(status_code=409, detail="This backup is not complete.")
    _log_backup(db, current_user, backup, "backup.downloaded")
    await db.commit()

    # On disk, because a backup can be larger than the memory
    handle, name = tempfile.mkstemp(suffix=".zip")
    try:
        with os.fdopen(handle, "wb") as target:
            await write_zip(backup, target)
    except Exception:
        os.unlink(name)
        raise
    return FileResponse(
        name,
        filename=f"backup_{backup.started_at:%Y-%m-%d}_{backup.id.hex[:8]}.zip",
        media_type="application/zip",
        background=BackgroundTask(os.unlink, name),
    )


@router.delete("/backups/{backup_id}", status_code=204)
async def remove_backup(
    backup_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> None:
    backup = await _backup_or_404(db, backup_id)
    if backup.status not in ("completed", "failed"):
        raise HTTPException(status_code=409, detail="This backup is in use right now.")
    _log_backup(db, current_user, backup, "backup.deleted")
    await delete_backup(db, backup)


@router.get("/activity")
async def get_activity(
    limit: int = Query(20, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get storage activity log."""
    query = (
        select(
            StorageActivityLog,
            Tenant.name.label("tenant_name"),
            func.coalesce(User.full_name, User.email).label("user_name"),
        )
        .outerjoin(Tenant, StorageActivityLog.tenant_id == Tenant.id)
        .outerjoin(User, StorageActivityLog.actor_id == User.id)
        .order_by(desc(StorageActivityLog.created_at))
        .limit(limit)
    )
    result = await db.execute(query)

    activities = []
    for row in result.all():
        a = row.StorageActivityLog
        activities.append(
            {
                "id": str(a.id),
                "action": a.action,
                "resource_type": a.resource_type,
                "tenant_name": row.tenant_name,
                "user_name": row.user_name,
                "metadata": a.metadata_json,
                "created_at": iso(a.created_at),
            },
        )

    return {"activities": activities}


class BucketCreate(BaseModel):
    # Supabase accepts lower case letters, digits, dots and dashes
    name: str = Field(min_length=3, max_length=63, pattern=r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$")
    bucket_type: str = "temp"
    is_public: bool = False
    description: str | None = Field(default=None, max_length=500)


async def _add_bucket(data: BucketCreate, db: AsyncSession) -> StorageBucket:
    """Create a bucket in Supabase (unless local) and add its record."""
    from app.core import storage as storage_core

    if not storage_core.is_local_storage():
        try:
            client = storage_core._client()
            await asyncio.to_thread(
                client.storage.create_bucket,
                data.name,
                options={"public": data.is_public},
            )
        except Exception as exc:
            if "exist" not in str(exc).lower():  # an existing bucket is simply used
                logger.error(f"[Storage] Bucket {data.name} not created: {exc}")
                raise HTTPException(
                    status_code=502, detail="The file storage did not create the bucket.",
                )

    bucket = StorageBucket(
        name=data.name,
        bucket_type=data.bucket_type,
        is_public=data.is_public,
        description=data.description,
    )
    db.add(bucket)
    return bucket


PLATFORM_BUCKET = "platform-files"
MAX_OWNER_UPLOAD_BYTES = 100 * 1024 * 1024
FILE_CATEGORIES = {
    "spreadsheet": {".xlsx", ".xls", ".csv", ".tsv"},
    "data": {".json", ".parquet"},
    "document": {".pdf", ".doc", ".docx", ".txt", ".md", ".ppt", ".pptx"},
    "image": {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"},
    "archive": {".zip", ".gz", ".tar", ".7z", ".rar"},
}


@router.post("/files/upload", status_code=201)
async def upload_platform_file(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Upload a file that belongs to the platform, not to a tenant."""
    from app.core import storage as storage_core

    # Read one byte more than allowed, so a huge file is never loaded completely
    content = await file.read(MAX_OWNER_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="The file is empty.")
    if len(content) > MAX_OWNER_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 100 MB).")

    bucket = await db.scalar(
        select(StorageBucket).where(StorageBucket.name == PLATFORM_BUCKET),
    )
    if not bucket:
        bucket = await _add_bucket(
            BucketCreate(
                name=PLATFORM_BUCKET, description="Files uploaded by the platform owner",
            ),
            db,
        )
        await db.flush()

    original_name = (file.filename or "upload").replace("\\", "/").split("/")[-1][:200]
    extension = PurePosixPath(original_name).suffix.lower()
    # The stored name is generated: the original may contain unsafe characters
    path = f"uploads/{uuid.uuid4()}{extension if extension[1:].isalnum() else ''}"
    content_type = file.content_type or "application/octet-stream"
    await storage_core.upload_file(PLATFORM_BUCKET, content, path, content_type)

    record = StorageFile(
        bucket_id=bucket.id,
        owner_id=current_user.id,
        file_name=original_name,
        file_path=path,
        file_size_bytes=len(content),
        file_type=content_type[:50],
        category=next(
            (name for name, exts in FILE_CATEGORIES.items() if extension in exts),
            "other",
        ),
    )
    db.add(record)
    await db.flush()
    db.add(
        StorageActivityLog(
            action="file.uploaded",
            resource_type="file",
            actor_id=current_user.id,
            metadata_json={
                "file_name": original_name,
                "file_id": str(record.id),
                "bucket": PLATFORM_BUCKET,
            },
        ),
    )
    await db.commit()
    return {"message": "File uploaded successfully", "file_id": str(record.id)}


@router.post("/buckets")
async def create_bucket(
    data: BucketCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Create a new storage bucket."""
    existing = await db.scalar(
        select(StorageBucket).where(StorageBucket.name == data.name),
    )
    if existing:
        raise HTTPException(status_code=400, detail="Bucket name already exists")

    new_bucket = await _add_bucket(data, db)
    await db.commit()
    await db.refresh(new_bucket)
    return {"message": "Bucket created successfully", "bucket_id": str(new_bucket.id)}


@router.delete("/buckets/{bucket_id}")
async def delete_bucket(
    bucket_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Delete a storage bucket."""
    bucket = await db.scalar(select(StorageBucket).where(StorageBucket.id == bucket_id))
    if not bucket:
        raise HTTPException(status_code=404, detail="Bucket not found")

    files = await db.scalar(
        select(func.count(StorageFile.id)).where(
            StorageFile.bucket_id == bucket.id, StorageFile.deleted_at.is_(None),
        ),
    )
    if files:
        raise HTTPException(
            status_code=409, detail="This bucket still has files. Delete them first.",
        )

    from app.core import storage as storage_core

    if not storage_core.is_local_storage():
        try:
            client = storage_core._client()
            await asyncio.to_thread(client.storage.delete_bucket, bucket.name)
        except Exception as exc:
            if "not found" not in str(exc).lower():
                logger.error(f"[Storage] Bucket {bucket.name} not deleted: {exc}")
                raise HTTPException(
                    status_code=502, detail="The file storage did not delete the bucket.",
                )

    await db.delete(bucket)
    await db.commit()
    return {"message": "Bucket deleted successfully"}


@router.delete("/files/{file_id}")
async def delete_file(
    file_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Delete a storage file."""
    file = await db.scalar(select(StorageFile).where(StorageFile.id == file_id))
    if not file:
        raise HTTPException(status_code=404, detail="File not found")

    bucket = await db.scalar(
        select(StorageBucket).where(StorageBucket.id == file.bucket_id),
    )
    bucket_name = bucket.name if bucket else "datasets"

    from app.core import storage as storage_core

    try:
        await storage_core.delete_file(bucket_name, file.file_path)
    except Exception as exc:
        logger.error(f"[Storage] File {file.id} not deleted: {exc}")
        raise HTTPException(status_code=502, detail="The file could not be deleted.")

    file.deleted_at = datetime.now(timezone.utc)
    db.add(
        StorageActivityLog(
            action="file.deleted",
            resource_type="file",
            tenant_id=file.tenant_id,
            actor_id=current_user.id,
            metadata_json={"file_name": file.file_name, "bucket": bucket_name},
        ),
    )
    await db.commit()
    return {"message": "File deleted successfully"}


@router.get("/files/{file_id}/download")
async def download_file(
    file_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Download a storage file or get its content stream."""
    file = await db.scalar(
        select(StorageFile).where(
            StorageFile.id == file_id, StorageFile.deleted_at.is_(None),
        ),
    )
    if not file:
        raise HTTPException(status_code=404, detail="File not found")

    bucket = await db.scalar(
        select(StorageBucket).where(StorageBucket.id == file.bucket_id),
    )
    bucket_name = bucket.name if bucket else "datasets"

    # Track download
    file.download_count = (file.download_count or 0) + 1

    act = StorageActivityLog(
        action="file.downloaded",
        resource_type="file",
        tenant_id=file.tenant_id,
        actor_id=current_user.id,
        metadata_json={
            "file_name": file.file_name,
            "file_id": str(file.id),
            "bucket": bucket_name,
        },
    )
    db.add(act)
    await db.commit()


    from app.core import storage as storage_core

    # Check local disk if exists
    if hasattr(storage_core, "LOCAL_UPLOADS_DIR"):
        local_path = (
            storage_core.LOCAL_UPLOADS_DIR
            / bucket_name
            / (file.file_path or file.file_name)
        )
        if local_path.exists() and local_path.is_file():
            return FileResponse(
                path=str(local_path),
                filename=file.file_name,
                media_type=file.file_type or "application/octet-stream",
            )

    if not storage_core.is_local_storage():
        try:
            content = await storage_core.download_file_bytes(
                bucket_name, file.file_path or file.file_name,
            )
            return Response(
                content=content,
                media_type=file.file_type or "application/octet-stream",
                headers={
                    "Content-Disposition": "attachment; "
                    f"filename*=UTF-8''{quote(file.file_name)}",
                },
            )
        except Exception as exc:
            logger.warning(f"[Storage] Download of {file.id} failed: {exc}")

    # File not available — do not serve fake data
    raise HTTPException(
        status_code=404,
        detail=f"File '{file.file_name}' is not available for download. It may be stored in a remote bucket or has been moved.",
    )
