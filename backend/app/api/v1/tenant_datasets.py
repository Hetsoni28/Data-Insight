import io
import logging
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import PurePosixPath
from typing import Any, Literal

import polars as pl
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from kombu.exceptions import OperationalError
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant_context import tenant_id_or_403
from app.api.deps import (
    RequirePermission,
    get_current_active_tenant_user,
    get_current_workspace,
    get_db,
)
from app.api.v1.tenant_dashboards import generate_dashboard_background_task
from app.core.exceptions import DataInsightException, found
from app.core.rate_limit import limiter
from app.core.websockets import manager as ws_manager
from app.models.ai_token_usage import AITokenUsage
from app.models.audit_log import AuditLog
from app.models.dashboard import Dashboard
from app.models.dataset import Dataset, DatasetStatus
from app.models.user import User
from app.models.workspace import Workspace
from app.permissions.dataset_permissions import can_delete_dataset
from app.repositories.user import users_by_id
from app.services.dataset import DatasetService
from app.services.dataset_query_service import (
    DatasetQueryService,
    QueryFilter,
    QueryMetric,
)
from app.services.ingestion.duckdb_engine import DuckDBEngine, quote_identifier

router = APIRouter()

# See ai-excel: a job that takes longer than this is taken as lost
AI_FILES_LOST_AFTER = timedelta(minutes=20)
logger = logging.getLogger(__name__)


class UploadDatasetRequest(BaseModel):
    name: str
    description: str | None = None
    file_type: str
    file_url: str
    file_size_bytes: int = Field(ge=0)
    original_filename: str
    workspace_id: uuid.UUID


@router.get(
    "/stats",
    summary="Get Dataset Center Statistics",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_stats(
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)

        # Base filter conditions
        base_conditions = [Dataset.tenant_id == tenant_id, Dataset.is_deleted == False]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        # Total datasets
        total_stmt = select(func.count(Dataset.id)).where(*base_conditions)
        total_res = await db.execute(total_stmt)
        total_datasets = total_res.scalar() or 0

        # Processing datasets
        proc_stmt = select(func.count(Dataset.id)).where(
            *base_conditions,
            or_(
                Dataset.status == DatasetStatus.profiling,
                Dataset.status == DatasetStatus.uploading,
            ),
        )
        proc_res = await db.execute(proc_stmt)
        processing_datasets = proc_res.scalar() or 0

        # Completed datasets
        comp_stmt = select(func.count(Dataset.id)).where(
            *base_conditions, Dataset.status == DatasetStatus.ready,
        )
        comp_res = await db.execute(comp_stmt)
        completed_datasets = comp_res.scalar() or 0

        # Failed datasets
        err_stmt = select(func.count(Dataset.id)).where(
            *base_conditions, Dataset.status == DatasetStatus.error,
        )
        err_res = await db.execute(err_stmt)
        failed_datasets = err_res.scalar() or 0

        # Storage used
        storage_stmt = select(func.sum(Dataset.file_size_bytes)).where(*base_conditions)
        storage_res = await db.execute(storage_stmt)
        storage_used = storage_res.scalar() or 0

        # Total rows processed
        rows_stmt = select(func.sum(Dataset.row_count)).where(*base_conditions)
        rows_res = await db.execute(rows_stmt)
        rows_processed = rows_res.scalar() or 0

        # Total cols analyzed
        cols_stmt = select(func.sum(Dataset.column_count)).where(*base_conditions)
        cols_res = await db.execute(cols_stmt)
        cols_analyzed = cols_res.scalar() or 0

        # AI Tasks (Reports, Excel, Dashboards) - querying AITokenUsage
        # AITokenUsage has no workspace_id column — filter by tenant only
        ai_tasks_stmt = (
            select(AITokenUsage.feature, func.count(AITokenUsage.id))
            .where(AITokenUsage.tenant_id == tenant_id)
            .group_by(AITokenUsage.feature)
        )
        ai_tasks_res = await db.execute(ai_tasks_stmt)

        ai_reports = 0
        ai_excel = 0
        dashboards = await db.scalar(
            select(func.count(Dashboard.id)).where(
                Dashboard.tenant_id == tenant_id, Dashboard.is_deleted == False,
                *([Dashboard.workspace_id == workspace.id] if workspace else []),
            ),
        )

        for feature, count in ai_tasks_res:
            if feature == "report_generation":
                ai_reports = count
            elif feature == "excel_generation":
                ai_excel = count

        # Avg Quality Score
        q_stmt = select(func.avg(Dataset.data_quality_score)).where(
            *base_conditions, Dataset.data_quality_score.is_not(None),
        )
        q_res = await db.execute(q_stmt)
        avg_quality = float(q_res.scalar() or 0)

        # The plan's storage limit. It covers all workspaces, so compare it with
        # everything the organization has stored. None means unlimited.
        from app.models.tenant import Tenant as TenantModel
        tenant_row = await db.scalar(select(TenantModel).where(TenantModel.id == tenant_id))
        storage_remaining = None
        if tenant_row and tenant_row.max_storage_gb:
            storage_remaining = max(
                0,
                int(tenant_row.max_storage_gb * 1024**3)
                - (tenant_row.current_storage_bytes or 0),
            )

        return {
            "status": "success",
            "data": {
                "total_datasets": total_datasets,
                "processing_jobs": processing_datasets,
                "completed_jobs": completed_datasets,
                "failed_jobs": failed_datasets,
                "storage_used_bytes": storage_used,
                "storage_remaining_bytes": storage_remaining,
                "rows_processed": rows_processed,
                "columns_analyzed": cols_analyzed,
                "ai_reports_generated": ai_reports,
                "ai_excel_generated": ai_excel,
                "dashboards_created": dashboards,
                "avg_quality_score": avg_quality,
            },
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.get(
    "/",
    summary="List Organization Datasets",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def list_datasets(
    search: str | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)

    base_conditions = [Dataset.tenant_id == tenant_id, Dataset.is_deleted == False]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = (
        select(Dataset).where(*base_conditions).order_by(desc(Dataset.created_at))
    )

    if search:
        stmt = stmt.where(Dataset.name.ilike(f"%{search}%"))

    # Count total for pagination metadata
    count_stmt = select(func.count(Dataset.id)).where(*base_conditions)
    if search:
        count_stmt = count_stmt.where(Dataset.name.ilike(f"%{search}%"))
    count_res = await db.execute(count_stmt)
    total = count_res.scalar() or 0

    stmt = stmt.offset(skip).limit(limit)
    rows = (await db.scalars(stmt)).all()
    uploaders = await users_by_id(db, (d.uploaded_by_id for d in rows))

    datasets = []
    for d in rows:
        u = uploaders.get(d.uploaded_by_id)
        datasets.append(
            {
                "id": str(d.id),
                "name": d.name,
                "description": d.description,
                "file_type": d.file_type,
                "file_size_bytes": d.file_size_bytes,
                "status": d.status,
                "row_count": d.row_count,
                "column_count": d.column_count,
                "data_quality_score": d.data_quality_score,
                "created_at": d.created_at,
                "updated_at": d.updated_at,
                "owner": {
                    "id": str(u.id) if u else None,
                    "name": u.full_name if u else "Unknown",
                    "email": u.email if u else None,
                },
                "uploaded_by_id": str(d.uploaded_by_id),
                "schema_info": d.profile.get("columns", {}) if d.profile else {},
            },
        )

    return {
        "status": "success",
        "data": datasets,
        "meta": {"total": total, "skip": skip, "limit": limit},
    }


@router.get(
    "/activities",
    summary="Recent AI Activities & Audit Log",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_activities(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)

        # Simple audit log query — filter by tenant + resource_type only.
        # Avoid CAST(resource_id AS UUID) JOIN with Dataset which causes full table scans.
        audit_stmt = (
            select(AuditLog, User)
            .outerjoin(User, AuditLog.user_id == User.id)
            .where(AuditLog.tenant_id == tenant_id, AuditLog.resource_type == "dataset")
            .order_by(desc(AuditLog.created_at))
            .offset(skip)
            .limit(limit)
        )

        audit_res = await db.execute(audit_stmt)
        audit_logs = []
        for log, u in audit_res:
            audit_logs.append(
                {
                    "id": str(log.id),
                    "action": log.action,
                    "resource_id": log.resource_id,
                    "created_at": log.created_at,
                    "actor_name": u.full_name if u else "System",
                    "type": "audit",
                },
            )

        # Get recent AI tasks — tenant-scoped only (fast indexed query)
        ai_stmt = (
            select(AITokenUsage)
            .where(AITokenUsage.tenant_id == tenant_id)
            .order_by(desc(AITokenUsage.created_at))
            .offset(skip)
            .limit(limit)
        )

        ai_res = await db.execute(ai_stmt)
        ai_logs = []
        for log in ai_res.scalars().all():
            ai_logs.append(
                {
                    "id": str(log.id),
                    "action": log.feature or "ai_task",
                    "cost_usd": float(log.cost_usd),
                    "tokens": log.total_tokens,
                    "created_at": log.created_at,
                    "type": "ai_activity",
                },
            )

        return {
            "status": "success",
            "data": {"audit_logs": audit_logs, "ai_activities": ai_logs},
        }

    except HTTPException:
        raise
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/{dataset_id}/schema",
    summary="Get Dataset Schema",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_schema(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [
        Dataset.id == dataset_id,
        Dataset.tenant_id == tenant_id,
        Dataset.is_deleted == False,
    ]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    dataset = res.scalar_one_or_none()

    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found")

    profile = dataset.profile or {}
    columns = profile.get("columns", [])

    if isinstance(columns, dict):
        mapped_columns = []
        for key, val in columns.items():
            mapped_columns.append(
                {
                    "name": val.get("name", key),
                    "type": val.get("dtype", "Unknown"),
                    "description": val.get("description", ""),
                    "nullable": val.get("null_count", 0) > 0,
                    "unique": val.get("unique_pct", 0) == 100,
                    "sample": (
                        val.get("top_values", [{"value": "N/A"}])[0].get("value")
                        if val.get("top_values")
                        else "N/A"
                    ),
                },
            )
        columns = mapped_columns

    return {"status": "success", "data": columns}


@router.get(
    "/{dataset_id}/insights",
    summary="Get AI Insights",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_insights(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    import json

    from app.repositories.dataset import DatasetRepository
    from app.services.ai_service import AIService

    # Only this organization's datasets; otherwise the AI would "analyse" nothing
    if not await DatasetRepository(db).get_tenant_dataset(tenant_id_or_403(current_user.tenant_id), dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found")

    try:
        ai = AIService(db)
        prompt = """Analyze the dataset context provided and return EXACTLY a JSON object with this exact schema (NO markdown formatting, just raw JSON):
{
  "executive_summary": "A 2 sentence summary of what this dataset is.",
  "kpis": ["Key observation 1", "Key observation 2", "Key observation 3"],
  "anomalies": ["Anomaly 1", "Anomaly 2"],
  "opportunities": ["Opportunity 1", "Opportunity 2"]
}"""
        res = await ai.copilot_chat(
            question=prompt, dataset_id=dataset_id, actor=current_user,
        )

        # Try to parse the answer as JSON
        content = res.get("answer", "")
        content = content.replace("```json", "").replace("```", "").strip()

        try:
            data = json.loads(content)
        except ValueError:
            # Not JSON: show what the AI wrote instead of inventing findings
            data = {
                "executive_summary": content,
                "kpis": [],
                "anomalies": [],
                "opportunities": [],
            }

        return {"status": "success", "data": data}
    except DataInsightException:
        raise  # quota, AI unavailable, not found: their own status codes
    except Exception:
        logger.exception("Dataset insights failed")
        raise HTTPException(status_code=500, detail="Could not generate insights for this dataset.")


@router.get(
    "/{dataset_id}/charts",
    summary="Get Auto-Generated Charts",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_charts(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    # Charts built from the stored profile: real row count and category counts
    from app.repositories.dataset import DatasetRepository

    ds_repo = DatasetRepository(db)
    dataset = await ds_repo.get_tenant_dataset(tenant_id_or_403(current_user.tenant_id), dataset_id)
    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found")

    charts = []
    if dataset.profile:
        row_count = dataset.profile.get("row_count", 0)
        charts.append(
            {
                "title": "Total Records",
                "type": "kpi",
                "metrics": {"value": row_count, "median": "N/A"},
            },
        )

        columns = dataset.profile.get("columns", {})
        if isinstance(columns, dict):
            for col_name, col_data in columns.items():
                if col_data.get("type") == "categorical" and "top_values" in col_data:
                    charts.append(
                        {
                            "title": f"{col_name} Distribution",
                            "type": "pie",
                            "data": [
                                {"name": v.get("value"), "value": v.get("count")}
                                for v in col_data.get("top_values", [])
                            ],
                        },
                    )
                    if len(charts) >= 3:
                        break

    return {"status": "success", "data": charts}


@router.get(
    "/{dataset_id}/preview",
    summary="Get Dataset Preview",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_preview(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    from app.services.dataset import DatasetService

    try:
        service = DatasetService(db)
        data = await service.get_preview_data(dataset_id, current_user)

        # Map to what the frontend expects
        mapped_columns = [
            {"name": col["name"], "type": col["dtype"]} for col in data["columns"]
        ]

        return {
            "status": "success",
            "data": {
                "columns": mapped_columns,
                "rows": data["preview_rows"],
                "preview_count": len(data["preview_rows"]),
            },
        }
    except DataInsightException:
        raise  # e.g. dataset not found -> 404
    except Exception:
        logger.exception("Dataset preview failed")
        raise HTTPException(status_code=500, detail="Failed to load the dataset preview.")


@router.get(
    "/{dataset_id}",
    summary="Get Dataset Details",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_details(
    dataset_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [
        Dataset.id == dataset_id,
        Dataset.tenant_id == tenant_id,
        Dataset.is_deleted == False,
    ]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    d = await db.scalar(select(Dataset).where(*base_conditions))
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")
    u = (await users_by_id(db, [d.uploaded_by_id])).get(d.uploaded_by_id)

    return {
        "status": "success",
        "data": {
            "id": str(d.id),
            "name": d.name,
            "description": d.description,
            "file_type": d.file_type,
            "file_size_bytes": d.file_size_bytes,
            "original_filename": d.original_filename,
            "status": d.status,
            "error_message": d.error_message,
            "row_count": d.row_count,
            "column_count": d.column_count,
            "data_quality_score": d.data_quality_score,
            "profile": d.profile,
            "excel_url": d.excel_url,
            "pdf_url": d.pdf_url,
            "created_at": d.created_at,
            "updated_at": d.updated_at,
            "owner": {
                "id": str(u.id) if u else None,
                "name": u.full_name if u else "Unknown",
                "email": u.email if u else None,
            },
            "uploaded_by_id": str(d.uploaded_by_id),
        },
    }


@router.post(
    "/upload",
    summary="Register Uploaded Dataset",
    dependencies=[Depends(RequirePermission("DATASET_UPLOAD"))],
)
async def upload_dataset(
    req: UploadDatasetRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)

        # Phase 5: Quota Enforcement
        from sqlalchemy import select

        from app.models.tenant import Tenant
        from app.services.entitlements import BillingResource, check_quota, get_usage

        tenant = found(await db.scalar(select(Tenant).where(Tenant.id == tenant_id)), "Organization")
        usage = await get_usage(tenant, db)
        quota = check_quota(tenant, usage, BillingResource.DATASETS)
        if not quota.allowed:
            raise HTTPException(
                status_code=402,
                detail="Dataset quota exceeded for your organization's plan.",
            )

        from app.services.quota_service import QuotaService

        quota_service = QuotaService(db)
        await quota_service.check_storage_quota(tenant_id, req.file_size_bytes)

        # The path comes from the client. It must stay inside this organization's
        # folder, or a dataset could be pointed at another organization's file.
        path_parts = req.file_url.replace("\\", "/").split("/")
        if path_parts[0] != str(tenant_id) or ".." in path_parts:
            raise HTTPException(status_code=400, detail="Invalid file location.")

        # Default name to filename (without extension) if not provided
        dataset_name = req.name or (
            req.original_filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").title()
            if req.original_filename else "Untitled Dataset"
        )

        d = Dataset(
            tenant_id=tenant_id,
            workspace_id=req.workspace_id,
            uploaded_by_id=current_user.id,
            name=dataset_name,
            description=req.description,
            file_type=req.file_type,
            file_url=req.file_url,
            file_size_bytes=req.file_size_bytes,
            original_filename=req.original_filename,
            status=DatasetStatus.uploading,
        )

        db.add(d)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="dataset.upload",
            resource_type="dataset",
            ip_address=request.client.host if request.client else "127.0.0.1",
            extra_metadata={"filename": req.original_filename},
        )
        db.add(audit)

        await db.commit()
        await quota_service.recount_storage(tenant_id)
        await db.refresh(d)

        await ws_manager.publish_tenant_event(
            str(tenant_id),
            "dataset_uploaded",
            {"dataset_id": str(d.id), "name": d.name},
        )

        # Auto-trigger AI Excel + PDF generation in background
        # This ensures every newly uploaded dataset gets a PDF automatically
        try:
            from app.worker.tasks.excel_tasks import generate_ai_excel_task

            generate_ai_excel_task.delay(str(d.id), str(current_user.id))
        except Exception as task_err:
            # Non-blocking: if Celery is down, the upload still succeeds
            import logging

            logging.getLogger(__name__).warning(
                f"Could not queue AI Excel task: {task_err}",
            )

        return {"status": "success", "data": {"id": str(d.id)}}

    except (HTTPException, DataInsightException):
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.delete(
    "/{dataset_id}",
    summary="Delete Dataset",
    # Who may delete depends on who uploaded it, so that is checked below
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def delete_dataset(
    dataset_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [
        Dataset.id == dataset_id,
        Dataset.tenant_id == tenant_id,
        Dataset.is_deleted == False,
    ]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()

    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    if not can_delete_dataset(current_user, d):
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to delete this dataset.",
        )

    d.is_deleted = True
    d.deleted_at = datetime.now(timezone.utc)

    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="dataset.delete",
        resource_type="dataset",
        resource_id=str(d.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()

    from app.services.quota_service import QuotaService

    await QuotaService(db).recount_storage(tenant_id)

    await ws_manager.publish_tenant_event(
        str(tenant_id), "dataset_deleted", {"dataset_id": str(d.id)},
    )

    return {"status": "success"}


async def analyze_in_background(
    tenant_id: uuid.UUID, dataset_id: uuid.UUID, user_id: uuid.UUID,
):
    """Read the file again, refresh the profile and quality score, then tell the page."""
    from app.db.session import AsyncSessionLocal
    from app.worker.tasks.dataset_tasks import _profile_dataset

    await _profile_dataset(None, str(dataset_id))

    async with AsyncSessionLocal() as db:
        d = await db.scalar(
            select(Dataset).where(
                Dataset.id == dataset_id, Dataset.tenant_id == tenant_id,
            ),
        )
        if not d:
            return
        ok = d.status == DatasetStatus.ready
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                user_id=user_id,
                action="dataset.analyze.completed" if ok else "dataset.analyze.failed",
                resource_type="dataset",
                resource_id=str(dataset_id),
                status="success" if ok else "failure",
            ),
        )
        await db.commit()

    await ws_manager.publish_tenant_event(
        str(tenant_id),
        "dataset_processed",
        {"dataset_id": str(dataset_id), "workflow_type": "analyze"},
    )


@router.post(
    "/{dataset_id}/analyze",
    summary="Analyze Dataset",
    dependencies=[Depends(RequirePermission("DATASET_ANALYZE"))],
)
@limiter.limit("5/minute")
async def analyze_dataset(
    dataset_id: uuid.UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        stmt = select(Dataset).where(*base_conditions)
        res = await db.execute(stmt)
        d = res.scalars().first()
        if not d:
            raise HTTPException(status_code=404, detail="Dataset not found")

        d.status = DatasetStatus.profiling

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="dataset.analyze.started",
            resource_type="dataset",
            resource_id=str(d.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)

        await db.commit()
        background_tasks.add_task(
            analyze_in_background, tenant_id, dataset_id, current_user.id,
        )
        return {"status": "success", "message": "Analysis started"}

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.post(
    "/{dataset_id}/ai-excel",
    summary="Generate AI Excel",
    dependencies=[Depends(RequirePermission("DATASET_AI_EXCEL"))],
)
@limiter.limit("3/minute")
async def generate_ai_excel(
    dataset_id: uuid.UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)

    # Phase 5: Quota Enforcement
    from sqlalchemy import select

    from app.models.tenant import Tenant
    from app.services.entitlements import BillingFeature, can_use_feature

    tenant = found(await db.scalar(select(Tenant).where(Tenant.id == tenant_id)), "Organization")
    if not can_use_feature(tenant, BillingFeature.AI_EXCEL):
        raise HTTPException(
            status_code=403,
            detail="AI Excel generation is not included in your organization's plan.",
        )

    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    # A second click must not pay for the same files twice. After a while the job
    # is taken as lost, for example because the queue was emptied.
    changed = d.updated_at if d.updated_at.tzinfo else d.updated_at.replace(tzinfo=timezone.utc)
    if (
        d.status == DatasetStatus.profiling
        and datetime.now(timezone.utc) - changed < AI_FILES_LOST_AFTER
    ):
        raise HTTPException(
            status_code=409, detail="The server is still working on this dataset.",
        )

    before = (d.status, d.excel_url)
    d.status = DatasetStatus.profiling
    d.excel_url = None

    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="dataset.ai-excel.started",
        resource_type="dataset",
        resource_id=str(d.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    from app.worker.tasks.excel_tasks import generate_ai_excel_task

    try:
        generate_ai_excel_task.delay(str(dataset_id), str(current_user.id))
    except OperationalError as exc:
        # Without the queue nobody would ever finish it
        logger.error("[AI Excel] The queue cannot be reached: %s", exc)
        d.status, d.excel_url = before
        await db.commit()
        raise HTTPException(
            status_code=503,
            detail="The files cannot be made now, because the job queue (Redis) does not answer.",
        ) from exc

    return {"status": "success", "message": "AI Excel generation started in background"}


@router.post(
    "/{dataset_id}/dashboard",
    summary="Create Dashboard",
    dependencies=[Depends(RequirePermission("DATASET_CREATE_DASHBOARD"))],
)
@limiter.limit("5/minute")
async def create_dashboard(
    dataset_id: uuid.UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        stmt = select(Dataset).where(*base_conditions)
        res = await db.execute(stmt)
        d = res.scalars().first()
        if not d:
            raise HTTPException(status_code=404, detail="Dataset not found")

        prompt = f"Overview of {d.name}"
        dashboard = Dashboard(
            tenant_id=tenant_id,
            workspace_id=d.workspace_id,
            created_by_id=current_user.id,
            primary_dataset_id=d.id,
            name=prompt[:255],
            description=f"AI-generated dashboard for {d.name}",
            layout_json={"widgets": []},
        )
        db.add(dashboard)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="dataset.dashboard.started",
            resource_type="dataset",
            resource_id=str(d.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)

        await db.commit()
        background_tasks.add_task(
            generate_dashboard_background_task, dashboard.id, d.id, prompt, tenant_id,
        )
        return {
            "status": "success",
            "message": "Dashboard generation started",
            "dashboard_id": str(dashboard.id),
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


class NLChartRequest(BaseModel):
    query: str


async def _record_usage(db, user, dataset_id, feature, usage) -> None:
    """Count an AI call against the organization's monthly AI quota."""
    from app.services.ai.base import LLMResponse
    from app.services.ai_usage import record_ai_usage

    if isinstance(usage, dict):
        if not usage.get("total_tokens"):
            return
        usage = LLMResponse(
            content="",
            prompt_tokens=usage.get("prompt_tokens", 0),
            completion_tokens=usage.get("completion_tokens", 0),
            total_tokens=usage.get("total_tokens", 0),
            cost_usd=usage.get("cost_usd", 0.0),
            latency_ms=usage.get("latency_ms", 0.0),
            provider=usage.get("provider", "unknown"),
            model=usage.get("model", "unknown"),
        )
    await record_ai_usage(
        db, usage, tenant_id=user.tenant_id, user_id=user.id, feature=feature, dataset_id=dataset_id,
    )


@router.post(
    "/{dataset_id}/nl-chart",
    summary="Generate Natural Language Chart",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
@limiter.limit("5/minute")
async def generate_nl_chart(
    dataset_id: uuid.UUID,
    req: NLChartRequest,
    request: Request,
    current_user: User = Depends(RequirePermission("DATASET_QUERY")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        base_conditions = [
            Dataset.id == dataset_id,
            Dataset.tenant_id == tenant_id,
            Dataset.is_deleted == False,
        ]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        stmt = select(Dataset).where(*base_conditions)
        res = await db.execute(stmt)
        d = res.scalars().first()
        if not d:
            raise HTTPException(status_code=404, detail="Dataset not found")

        from app.services.ai.router import LLMRouter
        from app.services.ai.visual_sql_agent import VisualSQLAgent

        # Get preview data and DF to feed into AI
        ds_service = DatasetService(db)
        df = await ds_service.load_dataframe(d)
        preview_data = await ds_service.get_preview_data(dataset_id, current_user)

        from app.services.quota_service import QuotaService

        await QuotaService(db).check_ai_quota(tenant_id_or_403(current_user.tenant_id), estimated_tokens=1500)

        router_instance = LLMRouter()
        agent = VisualSQLAgent(router_instance)

        result = await agent.execute_and_synthesize(
            question=req.query,
            df=df,
            schema_info=d.profile.get("columns", {}) if d.profile else {},
            preview_rows=preview_data.get("preview_rows", [])[:3],
        )
        await _record_usage(db, current_user, d.id, "nl_chart", result)

        return {"status": "success", "data": result}
    except (HTTPException, DataInsightException):
        raise
    except Exception as e:
        import logging

        logging.getLogger(__name__).exception("Failed to generate NL chart")
        raise HTTPException(
            status_code=500, detail=f"Failed to generate chart: {e!s}",
        )


class QueryRequest(BaseModel):
    dimensions: list[str] = []
    # Either plain column names (summed) or {"field": ..., "aggregation": ...}
    metrics: list[str | QueryMetric] = []
    filters: list[QueryFilter] = []
    limit: int = Field(default=100, ge=1, le=10_000)


class StructuredQueryRequest(BaseModel):
    dimension: str
    metric: str
    aggregation: str = "sum"
    limit: int = 100
    sort: list[dict] | None = None


@router.post(
    "/{dataset_id}/query/structured",
    summary="Structured Chart Query — GROUP BY dimension, aggregate metric",
    dependencies=[Depends(RequirePermission("DATASET_QUERY"))],
)
async def structured_chart_query(
    dataset_id: uuid.UUID,
    body: StructuredQueryRequest,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """
    Execute a dimension × metric GROUP BY query via DuckDB.
    Used by the Chart Builder preview pane.
    """
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id, Dataset.is_deleted == False]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    dataset = res.scalars().first()
    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found")

    agg = body.aggregation.upper()
    if agg not in ("SUM", "AVG", "COUNT", "MIN", "MAX"):
        raise HTTPException(status_code=422, detail=f"Unsupported aggregation: {agg}")

    try:
        df = await DatasetService(db).load_dataframe(dataset)
        for column in (body.dimension, body.metric):
            if column not in df.columns:
                raise HTTPException(
                    status_code=422, detail=f"Column '{column}' does not exist.",
                )

        dim_col = quote_identifier(body.dimension)
        met_col = quote_identifier(body.metric)
        # COUNT works on any column; the other aggregations need numbers
        value = met_col if agg == "COUNT" else f"TRY_CAST({met_col} AS DOUBLE)"
        limit = max(1, min(body.limit, 500))
        raw = DuckDBEngine.execute_query(
            df=df,
            sql=(
                f"SELECT {dim_col} AS dimension, {agg}({value}) AS metric "
                f"FROM dataset WHERE {dim_col} IS NOT NULL "
                f"GROUP BY {dim_col} ORDER BY metric DESC NULLS LAST"
            ),
            limit=limit,
        )
        rows = raw["rows"]
        data = [{body.dimension: dim, body.metric: met} for dim, met in rows]
        return {"columns": [body.dimension, body.metric], "rows": rows, "data": data}
    except DataInsightException:
        raise
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Chart query failed: {e!s}")



@router.post(
    "/{dataset_id}/query",
    summary="Query Dataset",
    dependencies=[Depends(RequirePermission("DATASET_QUERY"))],
)
async def query_dataset(
    dataset_id: uuid.UUID,
    request: QueryRequest,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        base_conditions = [
            Dataset.id == dataset_id,
            Dataset.tenant_id == tenant_id,
            Dataset.is_deleted == False,
        ]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        stmt = select(Dataset).where(*base_conditions)
        res = await db.execute(stmt)
        d = res.scalars().first()
        if not d:
            raise HTTPException(status_code=404, detail="Dataset not found")

        results = DatasetQueryService.execute_query(
            await DatasetService(db).load_dataframe(d), request.model_dump(),
        )
        return {"status": "success", "data": results}
    except (HTTPException, DataInsightException):
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.post(
    "/{dataset_id}/clean",
    summary="Clean Dataset",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
async def clean_dataset_api(
    dataset_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Cleans the dataset and streams a professionally formatted Excel directly to the user.

    Smart sampling strategy for large datasets (>500K rows):
      - Cleaner runs on FULL dataset → exact duplicate/null/empty counts
      - Profiler runs on a 500K sample → fast column-level stats
      - Excel data sheet capped at 500K rows → fast response (< 60 seconds)
      - Datasets >1M rows after cleaning → auto-exports as CSV instead

    The original dataset in the database is NOT modified.
    """
    import asyncio
    from fastapi.responses import Response

    from app.services.dataset import DatasetService
    from app.services.ingestion.clean_excel_builder import CleanExcelBuilder
    from app.services.ingestion.cleaner import DatasetCleaner
    from app.services.ingestion.profiler import DataProfiler

    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
        if workspace:
            base_conditions.append(Dataset.workspace_id == workspace.id)

        stmt = select(Dataset).where(*base_conditions)
        res = await db.execute(stmt)
        d = res.scalars().first()
        if not d:
            raise HTTPException(status_code=404, detail="Dataset not found")

        # 1. Load original data
        ds_svc = DatasetService(db)
        df_original = await ds_svc.load_dataframe(d)
        total_rows = len(df_original)

        # ── Smart sampling constants ──────────────────────────────────────────
        # For 1.8M row datasets profiling twice (before+after) in a web request
        # takes 3+ minutes and exceeds browser timeout. Smart sampling:
        #   - Clean FULL dataset → exact counts always
        #   - Profile 500K sample → fast column stats (< 30 seconds)
        #   - Write 500K rows to Excel → fast file build (< 30 seconds)
        PROFILE_SAMPLE = 500_000
        EXCEL_DATA_ROWS = 500_000   # Cap for Excel data sheet
        EXCEL_MAX_ROWS  = 1_048_575  # Excel absolute limit; above this → CSV

        # 2. Clean the FULL dataset — exact counts regardless of size
        df_cleaned, cleaning_metrics = await asyncio.to_thread(
            DatasetCleaner.clean_dataframe, df_original
        )
        clean_total = len(df_cleaned)

        # 3. Profile — sample for large datasets to stay within 60-second budget
        def _profile_both():
            if total_rows > PROFILE_SAMPLE:
                orig_sample  = df_original.sample(n=min(PROFILE_SAMPLE, total_rows), seed=42)
                clean_sample = df_cleaned.sample(n=min(PROFILE_SAMPLE, clean_total), seed=42)
            else:
                orig_sample  = df_original
                clean_sample = df_cleaned
            op = DataProfiler.profile_dataframe(orig_sample)
            cp = DataProfiler.profile_dataframe(clean_sample)
            # Inject EXACT row counts from the full-dataset cleaning
            op["row_count"] = total_rows
            op["column_count"] = len(df_original.columns)
            cp["row_count"] = clean_total
            cp["column_count"] = len(df_cleaned.columns)
            return op, cp

        original_profile, clean_profile = await asyncio.to_thread(_profile_both)

        # 4. Very large datasets (>1M rows) → export as CSV (no xlsxwriter build)
        if clean_total > EXCEL_MAX_ROWS:
            csv_bytes = await asyncio.to_thread(
                lambda: df_cleaned.write_csv().encode("utf-8-sig")
            )
            safe_name = "".join(c if c.isalnum() or c in "-_." else "_" for c in f"Clean_{d.name}") + ".csv"
            audit = AuditLog(
                tenant_id=tenant_id, user_id=current_user.id,
                action="dataset.cleaned", resource_type="dataset",
                resource_id=str(d.id),
                ip_address=request.client.host if request.client else "127.0.0.1",
            )
            db.add(audit)
            await db.commit()
            return Response(
                content=csv_bytes,
                media_type="text/csv",
                headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
            )

        # 5. Cap the data sheet for Excel build speed
        #    (writing 1M rows in xlsxwriter takes 5+ minutes in a web request)
        df_for_excel = (
            df_cleaned.head(EXCEL_DATA_ROWS)
            if clean_total > EXCEL_DATA_ROWS
            else df_cleaned
        )

        # 6. Build the formatted 3-tab Excel
        excel_bytes = await asyncio.to_thread(
            lambda: CleanExcelBuilder(
                df_original=df_original,
                df_cleaned=df_for_excel,
                cleaning_metrics=cleaning_metrics,
                original_profile=original_profile,
                clean_profile=clean_profile,
                dataset_name=d.name,
            ).build()
        )

        safe_name = "".join(c if c.isalnum() or c in "-_." else "_" for c in f"Clean_{d.name}") + ".xlsx"

        audit = AuditLog(
            tenant_id=tenant_id, user_id=current_user.id,
            action="dataset.cleaned", resource_type="dataset",
            resource_id=str(d.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)
        await db.commit()

        return Response(
            content=excel_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
        )

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Cleaning failed: {e!s}")


@router.post(
    "/{dataset_id}/clean-export",
    summary="Start Clean Export (background task)",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
async def start_clean_export(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Triggers a Celery background task to clean the FULL dataset and export ALL rows.

    Logic:
      - Clean rows ≤ 1,048,575  →  3-tab Excel (quality dashboard + ALL clean rows)
      - Clean rows > 1,048,575  →  ZIP containing quality Excel + full CSV with ALL rows

    Returns task is queued immediately. Poll GET /{dataset_id} for status.
    """
    from app.worker.tasks.excel_tasks import generate_clean_export_task

    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    # Trigger the Celery task
    task = generate_clean_export_task.delay(str(dataset_id), str(current_user.id))

    return {"status": "queued", "task_id": task.id, "message": "Clean export started. Poll dataset status for completion."}


@router.get(
    "/{dataset_id}/clean-export-download",
    summary="Download Clean Export (Excel or ZIP)",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
async def download_clean_export(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Downloads the clean export file once the background task completes.
    Returns Excel (.xlsx) for datasets ≤ 1,048,575 rows,
    or ZIP (.zip) containing quality Excel + full CSV for larger datasets.
    """
    from app.core.storage import is_local_storage

    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    # excel_url stores "clean_export::<filename>" when a clean export is ready
    if not d.excel_url or not d.excel_url.startswith("clean_export::"):
        raise HTTPException(status_code=404, detail="Clean export not ready yet")

    stored_filename = d.excel_url.removeprefix("clean_export::")
    # Exports saved before paths were scoped per organization may hold another
    # organization's data, so they are never served — the user regenerates them.
    if not stored_filename.startswith(f"{d.tenant_id}/"):
        raise HTTPException(
            status_code=404, detail="Please generate the clean export again.",
        )
    is_zip = stored_filename.endswith(".zip")
    media_type = "application/zip" if is_zip else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    if is_local_storage():
        from fastapi.responses import FileResponse

        from app.core.storage import DATASETS_BUCKET, LOCAL_UPLOADS_DIR

        local_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / stored_filename
        if not local_path.exists():
            raise HTTPException(status_code=404, detail="Clean export file missing on disk")
        return FileResponse(path=str(local_path), filename=local_path.name, media_type=media_type)

    from fastapi.responses import RedirectResponse

    from app.core.storage import DATASETS_BUCKET, get_signed_url

    url = await get_signed_url(DATASETS_BUCKET, stored_filename, expires_in=300)
    return RedirectResponse(url)


@router.get("/{dataset_id}/files", summary="The Excel and PDF made from a dataset")
async def dataset_files(
    dataset_id: uuid.UUID,
    current_user: User = Depends(RequirePermission("DATASET_DOWNLOAD")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Only files that really exist are listed, with their size and the time they were made."""
    from app.core.storage import DATASETS_BUCKET, stored_file_facts

    conditions = [
        Dataset.id == dataset_id,
        Dataset.tenant_id == tenant_id_or_403(current_user.tenant_id),
    ]
    if workspace:
        conditions.append(Dataset.workspace_id == workspace.id)
    d = found(await db.scalar(select(Dataset).where(*conditions)), "Dataset")

    paths = {"excel": d.excel_url, "pdf": d.pdf_url}
    files = []
    for kind, path in paths.items():
        # excel_url also remembers the cleaned copy, which is another file
        if path and not path.startswith("clean_export::"):
            facts = await stored_file_facts(DATASETS_BUCKET, path)
            if facts:
                files.append({"id": kind, **facts})
    return {"data": files}


@router.get("/{dataset_id}/files/{kind}/link", summary="A short-lived link to the Excel or PDF")
async def dataset_file_link(
    dataset_id: uuid.UUID,
    kind: Literal["excel", "pdf"],
    view: bool = False,
    current_user: User = Depends(RequirePermission("DATASET_DOWNLOAD")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """The browser downloads the file itself with this link, so its size does not matter.
    `view` opens a PDF instead of saving it."""
    from app.core.storage import DATASETS_BUCKET, get_signed_url, stored_file_facts

    conditions = [
        Dataset.id == dataset_id,
        Dataset.tenant_id == tenant_id_or_403(current_user.tenant_id),
    ]
    if workspace:
        conditions.append(Dataset.workspace_id == workspace.id)
    d = found(await db.scalar(select(Dataset).where(*conditions)), "Dataset")

    path = d.excel_url if kind == "excel" else d.pdf_url
    if not path or path.startswith("clean_export::") or not await stored_file_facts(DATASETS_BUCKET, path):
        raise HTTPException(status_code=404, detail="This file does not exist. Make the files again.")
    name = f"{d.name}.{'xlsx' if kind == 'excel' else 'pdf'}".replace("/", "_")
    if view and kind == "pdf":
        url = await get_signed_url(DATASETS_BUCKET, path, expires_in=300)
        return {"url": f"{url}&view=true" if url.startswith("/") else url}
    return {"url": await get_signed_url(DATASETS_BUCKET, path, expires_in=300, save_as=name)}


@router.get("/{dataset_id}/excel-download", summary="Download AI Excel")
async def download_ai_excel(
    dataset_id: uuid.UUID,
    current_user: User = Depends(RequirePermission("DATASET_DOWNLOAD")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Returns the AI-generated Excel file as a streaming download.
    Works with both local storage (FileResponse) and Supabase (redirect).
    """
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    if not d.excel_url:
        raise HTTPException(status_code=404, detail="Excel not generated yet")

    from app.core.storage import is_local_storage

    if is_local_storage():
        from fastapi.responses import FileResponse

        from app.core.storage import DATASETS_BUCKET, LOCAL_UPLOADS_DIR

        local_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / d.excel_url
        if not local_path.exists():
            raise HTTPException(status_code=404, detail="Excel file missing on disk")
        safe_name = f"AI_Excel_{d.name}.xlsx".replace("/", "_")
        return FileResponse(
            path=str(local_path),
            filename=safe_name,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    from fastapi.responses import RedirectResponse

    from app.core.storage import DATASETS_BUCKET, get_signed_url

    url = await get_signed_url(DATASETS_BUCKET, d.excel_url, expires_in=300)
    return RedirectResponse(url)


@router.get("/{dataset_id}/pdf-download", summary="Download AI PDF Report")
async def download_ai_pdf(
    dataset_id: uuid.UUID,
    current_user: User = Depends(RequirePermission("DATASET_DOWNLOAD")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """Returns the AI-generated PDF Report as a streaming download."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    base_conditions = [Dataset.id == dataset_id, Dataset.tenant_id == tenant_id]
    if workspace:
        base_conditions.append(Dataset.workspace_id == workspace.id)

    stmt = select(Dataset).where(*base_conditions)
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    if not d.pdf_url:
        raise HTTPException(status_code=404, detail="PDF not generated yet")

    from app.core.storage import is_local_storage

    if is_local_storage():
        from fastapi.responses import FileResponse

        from app.core.storage import DATASETS_BUCKET, LOCAL_UPLOADS_DIR

        local_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / d.pdf_url
        if not local_path.exists():
            raise HTTPException(status_code=404, detail="PDF file missing on disk")
        safe_name = f"AI_Report_{d.name}.pdf".replace("/", "_")
        return FileResponse(
            path=str(local_path), filename=safe_name, media_type="application/pdf",
        )
    from fastapi.responses import RedirectResponse

    from app.core.storage import DATASETS_BUCKET, get_signed_url

    url = await get_signed_url(DATASETS_BUCKET, d.pdf_url, expires_in=300)
    return RedirectResponse(url)


# =================================================================================
# Data Alerts
# =================================================================================


class DatasetAlertCreate(BaseModel):
    name: str
    metric_column: str
    condition: Literal[">", "<", ">=", "<=", "==", "!="]
    threshold_value: float


@router.get(
    "/{dataset_id}/alerts",
    summary="Get Dataset Alerts",
    dependencies=[Depends(RequirePermission("DATASET_VIEW"))],
)
async def get_dataset_alerts(
    dataset_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    from app.models.dataset_alert import DatasetAlert

    stmt = select(DatasetAlert).where(
        DatasetAlert.dataset_id == dataset_id,
        DatasetAlert.tenant_id == current_user.tenant_id,
    )
    res = await db.execute(stmt)
    alerts = res.scalars().all()
    return {"status": "success", "data": alerts}


@router.post(
    "/{dataset_id}/alerts",
    summary="Create Dataset Alert",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
async def create_dataset_alert(
    dataset_id: uuid.UUID,
    req: DatasetAlertCreate,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    from app.models.dataset_alert import DatasetAlert

    owned = await db.scalar(
        select(Dataset.id).where(
            Dataset.id == dataset_id,
            Dataset.tenant_id == current_user.tenant_id,
            Dataset.is_deleted == False,
        ),
    )
    if not owned:
        raise HTTPException(status_code=404, detail="Dataset not found")

    alert = DatasetAlert(
        tenant_id=current_user.tenant_id,
        dataset_id=dataset_id,
        name=req.name,
        metric_column=req.metric_column,
        condition=req.condition,
        threshold_value=req.threshold_value,
        is_active=True,
    )
    db.add(alert)
    await db.commit()
    await db.refresh(alert)

    # Trigger an immediate evaluation
    from app.worker.tasks.excel_tasks import evaluate_single_alert_task

    evaluate_single_alert_task.delay(str(alert.id), str(current_user.id))

    return {"status": "success", "data": alert}


@router.delete(
    "/{dataset_id}/alerts/{alert_id}",
    summary="Delete Dataset Alert",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
async def delete_dataset_alert(
    dataset_id: uuid.UUID,
    alert_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    from app.models.dataset_alert import DatasetAlert

    stmt = select(DatasetAlert).where(
        DatasetAlert.id == alert_id, DatasetAlert.tenant_id == current_user.tenant_id,
    )
    res = await db.execute(stmt)
    alert = res.scalars().first()
    if alert:
        await db.delete(alert)
        await db.commit()
    return {"status": "success"}


# =================================================================================
# AI Data Cleaning
# =================================================================================


class CleanApplyRequest(BaseModel):
    operations: list[dict[str, Any]]


EXCEL_MAX_ROWS = 1_048_575


def write_dataframe(df: pl.DataFrame, ext: str) -> bytes | None:
    """Serialize df in the given file format, or None if that is not possible."""
    buf = io.BytesIO()
    if ext in ("csv", "txt"):
        df.write_csv(buf)
    elif ext in ("tsv", "tab"):
        df.write_csv(buf, separator="\t")
    elif ext == "json":
        df.write_json(buf)
    elif ext in ("parquet", "pq"):
        df.write_parquet(buf)
    elif ext == "xlsx" and len(df) <= EXCEL_MAX_ROWS:
        df.write_excel(buf)
    else:
        return None
    return buf.getvalue()


@router.post(
    "/{dataset_id}/cleaning/suggestions",
    summary="Get AI Cleaning Suggestions",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
@limiter.limit("5/minute")
async def get_cleaning_suggestions(
    dataset_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Dataset).where(
        Dataset.id == dataset_id, Dataset.tenant_id == current_user.tenant_id,
    )
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    from app.services.ai.cleaning_agent import CleaningAgent
    from app.services.ai.router import LLMRouter
    from app.services.dataset import DatasetService

    ds_svc = DatasetService(db)
    df = await ds_svc.load_dataframe(d)

    from app.services.quota_service import QuotaService

    await QuotaService(db).check_ai_quota(tenant_id_or_403(current_user.tenant_id), estimated_tokens=2000)

    router_instance = LLMRouter()
    agent = CleaningAgent(router_instance)

    # The AI sees a few rows; every fix is then checked and counted against all rows
    suggestions = await agent.suggest_cleaning(df)
    if agent.last_response:
        await _record_usage(db, current_user, d.id, "data_cleaning", agent.last_response)

    return {"status": "success", "data": suggestions}


@router.post(
    "/{dataset_id}/cleaning/apply",
    summary="Apply AI Cleaning",
    dependencies=[Depends(RequirePermission("DATASET_EXPORT"))],
)
@limiter.limit("5/minute")
async def apply_cleaning_operations(
    dataset_id: uuid.UUID,
    req: CleanApplyRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Dataset).where(
        Dataset.id == dataset_id, Dataset.tenant_id == current_user.tenant_id,
    )
    res = await db.execute(stmt)
    d = res.scalars().first()
    if not d:
        raise HTTPException(status_code=404, detail="Dataset not found")

    from app.core.storage import (
        DATASETS_BUCKET,
        dataset_storage_path,
        delete_file,
        upload_file,
    )
    from app.services.ai.cleaning_agent import CleaningAgent
    from app.services.quota_service import QuotaService

    ds_svc = DatasetService(db)
    df = await ds_svc.load_dataframe(d)

    agent = CleaningAgent()  # applying needs no AI
    try:
        df_cleaned = agent.apply_operations(df, req.operations)
    except pl.exceptions.PolarsError as e:
        raise HTTPException(
            status_code=422, detail=f"This cleaning step does not fit the data: {e}",
        )
    if not agent.applied:
        raise HTTPException(
            status_code=422,
            detail="These fixes no longer match the data. Look for problems again.",
        )
    if df_cleaned.is_empty():
        raise HTTPException(
            status_code=422, detail="These steps would remove every row.",
        )

    # Re-profile first: if that fails, the stored file is still untouched
    from app.services.ingestion.profiler import DataProfiler

    profile = DataProfiler.profile_dataframe(df_cleaned)

    # Keep the file format, because the extension decides how the file is read back
    old_path = d.file_url
    new_path = old_path
    ext = PurePosixPath(old_path).suffix.lower().lstrip(".")
    file_bytes = write_dataframe(df_cleaned, ext)
    if file_bytes is None:
        # Too big for Excel, or a format that cannot be written: store it as CSV
        stem = PurePosixPath(d.original_filename or d.name).stem
        new_path = dataset_storage_path(d.tenant_id, f"{stem}.csv")
        file_bytes = write_dataframe(df_cleaned, "csv")
        d.file_type = "csv"
    if file_bytes is None:
        raise HTTPException(status_code=500, detail="Could not save the cleaned data.")

    await upload_file(DATASETS_BUCKET, file_bytes, new_path)
    d.file_url = new_path
    d.file_size_bytes = len(file_bytes)
    d.profile = profile
    d.row_count = profile["row_count"]
    d.column_count = profile["column_count"]
    d.data_quality_score = profile.get("quality_score") or profile.get("data_quality_score")
    d.updated_at = datetime.now(timezone.utc)

    await db.commit()

    await QuotaService(db).recount_storage(d.tenant_id)
    if new_path != old_path:
        await delete_file(DATASETS_BUCKET, old_path)

    # Rebuild the Excel and PDF from the cleaned data; the data is saved either way
    from app.worker.tasks.excel_tasks import generate_ai_excel_task

    try:
        generate_ai_excel_task.delay(str(d.id), str(current_user.id))
    except Exception as exc:
        logger.warning("Could not queue the Excel rebuild after cleaning: %s", exc)

    return {"status": "success", "message": "Cleaning applied successfully"}
