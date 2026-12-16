import asyncio
import os
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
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
from pydantic import BaseModel
from sqlalchemy import and_, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask

from app.api.deps import get_current_user, get_db
from app.core.config import settings
from app.db.router import from_dedicated_databases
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
from app.worker.tasks.backup_tasks import restore_backup_task, run_backup_task

router = APIRouter(prefix="", tags=["owner-storage"])


def require_owner(current_user: User = Depends(get_current_user)):
    # Fallback to is_owner
    if getattr(current_user, "role", "") != "owner" and not getattr(
        current_user, "is_owner", False,
    ):
        raise HTTPException(status_code=403, detail="Not authorized")
    return current_user


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get live KPIs for the Storage Command Center."""
    # Total storage used (bytes)
    total_size = await db.scalar(
        select(func.sum(StorageFile.file_size_bytes)).where(
            StorageFile.deleted_at.is_(None),
        ),
    )
    total_size = int(total_size or 0)

    # Total files
    total_files = await db.scalar(
        select(func.count(StorageFile.id)).where(StorageFile.deleted_at.is_(None)),
    )

    # Active buckets
    total_buckets = await db.scalar(select(func.count(StorageBucket.id)))

    # Storage by category
    categories_res = await db.execute(
        select(StorageFile.category, func.count(StorageFile.id))
        .where(StorageFile.deleted_at.is_(None))
        .group_by(StorageFile.category),
    )
    category_counts = {cat: count for cat, count in categories_res.all()}

    # Backups
    total_backups = await db.scalar(
        select(func.count(StorageBackup.id)).where(StorageBackup.status == "completed"),
    )

    # Calculate costs
    gb_used = float(total_size) / (1024**3)
    storage_cost = gb_used * settings.STORAGE_COST_PER_GB

    return {
        "kpis": {
            "total_storage_bytes": total_size,
            "total_storage_gb": round(gb_used, 2),
            "total_files": total_files or 0,
            "active_buckets": total_buckets or 0,
            "total_backups": total_backups or 0,
            "storage_cost_usd": round(storage_cost, 2),
            "categories": {
                "dataset": category_counts.get("data", 0)
                + category_counts.get("spreadsheet", 0),
                "report": category_counts.get("document", 0),
                "ai_generated": category_counts.get("ai_generated", 0)
                + category_counts.get("other", 0),
                "image": category_counts.get("image", 0),
            },
        },
    }


@router.get("/analytics")
async def get_analytics(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get timeseries analytics for storage growth."""
    # Query actual file created_at for time-series points.
    # We group by day for the last 30 days.

    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)

    # Growth by day
    # Detect dialect from DATABASE_URL setting (db.bind not available on async sessions)
    db_url = str(settings.DATABASE_URL) if hasattr(settings, "DATABASE_URL") else ""
    if "sqlite" in db_url:
        day_expr = func.strftime("%Y-%m-%d", StorageFile.created_at).label("day")
    else:
        day_expr = func.date_trunc("day", StorageFile.created_at).label("day")

    growth_query = (
        select(day_expr, func.sum(StorageFile.file_size_bytes).label("size"))
        .where(StorageFile.created_at >= thirty_days_ago)
        .where(StorageFile.deleted_at.is_(None))
        .group_by("day")
        .order_by("day")
    )
    growth_res = await db.execute(growth_query)

    trends = []
    cumulative = 0
    for row in growth_res.all():
        cumulative += int(row.size or 0)
        trends.append(
            {
                "date": (
                    row.day
                    if isinstance(row.day, str)
                    else row.day.strftime("%Y-%m-%d")
                ),
                "daily_bytes": int(row.size or 0),
                "cumulative_bytes": cumulative,
            },
        )

    return {"trends": trends}


@router.get("/organizations")
async def get_organization_storage(
    limit: int = Query(20, le=100),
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
                "percent_used": min(round(percent_used, 1), 100),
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
                "region": bucket.region,
                "file_count": count or 0,
                "total_bytes": int(size or 0),
                "created_at": (
                    bucket.created_at.isoformat() if bucket.created_at else None
                ),
            },
        )

    return {"buckets": buckets}


@router.get("/files")
async def get_files(
    q: str | None = None,
    bucket_id: str | None = None,
    limit: int = Query(50, le=200),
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
        .outerjoin(StorageBucket)
        .outerjoin(Tenant)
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

    query = query.order_by(desc(StorageFile.created_at)).limit(limit)
    result = await db.execute(query)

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
                "created_at": f.created_at.isoformat() if f.created_at else None,
            },
        )

    return {"files": files}


@router.get("/backups")
async def get_backups(
    limit: int = Query(20, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get backup center status."""
    result = await db.execute(
        select(StorageBackup, Tenant.name)
        .outerjoin(Tenant, StorageBackup.tenant_id == Tenant.id)
        .order_by(desc(StorageBackup.started_at))
        .limit(limit),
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
                "created_at": b.started_at.isoformat() if b.started_at else None,
                "completed_at": b.completed_at.isoformat() if b.completed_at else None,
                "tenant_id": str(b.tenant_id) if b.tenant_id else None,
                "tenant_name": tenant_name,
                "error_message": b.error_message,
                "details": b.details,
                "can_restore": b.status == "completed" and bool(b.file_path),
            }
            for b, tenant_name in backups
        ],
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
        select(StorageActivityLog, Tenant.name.label("tenant_name"))
        .outerjoin(Tenant)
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
                "metadata": a.metadata_json,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            },
        )

    return {"activities": activities}


@router.get("/security")
async def get_security(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get security overview for storage."""
    # Public vs Private files
    public_count = await db.scalar(
        select(func.count(StorageFile.id)).where(
            StorageFile.is_public == True, StorageFile.deleted_at.is_(None),
        ),
    )
    private_count = await db.scalar(
        select(func.count(StorageFile.id)).where(
            StorageFile.is_public == False, StorageFile.deleted_at.is_(None),
        ),
    )

    # Encrypted files (assuming all new ones are true by default)
    encrypted_count = await db.scalar(
        select(func.count(StorageFile.id)).where(
            StorageFile.is_encrypted == True, StorageFile.deleted_at.is_(None),
        ),
    )

    total = (public_count or 0) + (private_count or 0)
    unencrypted_files = total - (encrypted_count or 0)
    malware_scanned = (
        await db.scalar(
            select(func.count(StorageFile.id)).where(
                StorageFile.is_malware_scanned == True,
            ),
        )
        or 0
    )

    # Calculate health score dynamically based on real security metrics
    score = 100
    if total > 0:
        # Penalize for high public ratio
        public_ratio = (public_count or 0) / total
        if public_ratio > 0.1:
            score -= public_ratio * 30  # up to -30 points

        # Penalize for unencrypted files
        unencrypted_ratio = unencrypted_files / total
        score -= unencrypted_ratio * 40  # up to -40 points

        # Penalize for unscanned files
        unscanned_ratio = (total - malware_scanned) / total
        score -= unscanned_ratio * 20  # up to -20 points

    return {
        "security": {
            "public_files": public_count or 0,
            "private_files": private_count or 0,
            "encrypted_files": encrypted_count or 0,
            "unencrypted_files": unencrypted_files,
            "malware_scanned_files": malware_scanned,
            "health_score": max(0, min(100, int(score))),
        },
    }



class BucketCreate(BaseModel):
    name: str
    bucket_type: str = "temp"
    is_public: bool = False
    description: str | None = None
    region: str = "us-east-1"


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
        except Exception:
            # Continue even if it exists in Supabase
            pass

    bucket = StorageBucket(
        name=data.name,
        bucket_type=data.bucket_type,
        is_public=data.is_public,
        description=data.description,
        region=data.region,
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

    from app.core import storage as storage_core

    if not storage_core.is_local_storage():
        try:
            client = storage_core._client()
            client.storage.delete_bucket(bucket.name)
        except Exception:
            pass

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
    except Exception:
        pass

    file.deleted_at = datetime.now(timezone.utc)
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
