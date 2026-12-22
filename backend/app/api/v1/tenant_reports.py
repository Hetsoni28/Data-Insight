import asyncio
import io
import uuid
from datetime import datetime, timezone
from typing import Literal
from urllib.parse import quote, unquote, urlsplit

import pandas as pd
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
)
from fastapi.responses import StreamingResponse
from loguru import logger
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import found
from app.core.tenant_context import tenant_id_or_403
from app.api.deps import (
    RequirePermission,
    get_current_active_tenant_user,
    get_current_workspace,
    get_db,
)
from app.core.rate_limit import limiter
from app.core.storage import (
    DATASETS_BUCKET,
    REPORTS_BUCKET,
    download_file_bytes,
    report_storage_path,
    upload_file,
)
from app.core.websockets import manager as ws_manager
from app.models.audit_log import AuditLog
from app.models.dataset import Dataset
from app.models.report import Report, ReportStatus, ReportType
from app.models.report_bookmark import ReportBookmark
from app.models.report_schedule import ReportSchedule
from app.models.tenant import Tenant
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.user import users_by_id
from app.schemas.report import ReportScheduleCreate, ReportScheduleResponse
from app.services.dataset_query_service import QueryFilter, QueryMetric
from app.services.report_export_service import PdfUnavailableError, ReportExportService
from app.services.report_query_service import ReportQueryService
from app.worker.tasks.ai_report_tasks import (
    generate_ai_analysis_task,
    generate_bi_dashboard_task,
    generate_executive_summary_task,
    generate_trend_forecast_task,
)
from app.worker.tasks.report_tasks import generate_excel_report_task

router = APIRouter()


class ReportExportRequest(BaseModel):
    format_type: Literal["csv", "json", "pdf"]


class ReportQueryRequest(BaseModel):
    dataset_id: uuid.UUID
    dimensions: list[str] = []
    metrics: list[QueryMetric] = []
    filters: list[QueryFilter] = []
    limit: int = Field(default=100, ge=1, le=10_000)


class GenerateReportRequest(BaseModel):
    dataset_id: uuid.UUID
    title: str
    report_type: str = ReportType.excel
    report_category: str = "executive"


@router.get(
    "/stats",
    summary="Get Reports Center Statistics",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report_stats(
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)

        base_conditions = [Report.tenant_id == tenant_id, Report.is_deleted == False]
        if workspace:
            base_conditions.append(Report.workspace_id == workspace.id)

        # Total reports
        total_stmt = select(func.count(Report.id)).where(*base_conditions)
        total_res = await db.execute(total_stmt)
        total_reports = total_res.scalar() or 0

        # AI Reports
        ai_stmt = select(func.count(Report.id)).where(
            *base_conditions, Report.ai_tokens_used > 0,
        )
        ai_res = await db.execute(ai_stmt)
        ai_reports = ai_res.scalar() or 0

        # Ready reports (success count)
        ready_stmt = select(func.count(Report.id)).where(
            *base_conditions, Report.status == "ready",
        )
        ready_res = await db.execute(ready_stmt)
        ready_count = ready_res.scalar() or 0

        # Error reports
        error_stmt = select(func.count(Report.id)).where(
            *base_conditions, Report.status == "error",
        )
        error_res = await db.execute(error_stmt)
        error_count = error_res.scalar() or 0

        # Success rate (exclude still-generating from denominator)
        completed = ready_count + error_count
        # None until a report has finished: no rate is better than an invented 100%
        success_rate = round((ready_count / completed * 100), 1) if completed > 0 else None

        # Avg generation time from ready reports (updated_at - created_at)
        time_stmt = select(
            func.avg(
                func.extract("epoch", Report.updated_at) - func.extract("epoch", Report.created_at)
            )
        ).where(*base_conditions, Report.status == "ready")
        time_res = await db.execute(time_stmt)
        avg_time = round(float(time_res.scalar() or 0), 1)

        # Real scheduled count
        sched_stmt = select(func.count(ReportSchedule.id)).where(
            ReportSchedule.tenant_id == tenant_id,
            ReportSchedule.is_active == True,
        )
        sched_res = await db.execute(sched_stmt)
        scheduled = sched_res.scalar() or 0

        return {
            "status": "success",
            "data": {
                "total_reports": total_reports,
                "ai_reports": ai_reports,
                "scheduled_reports": scheduled,
                "success_rate": success_rate,
                "avg_generation_time_sec": avg_time,
            },
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")



@router.get(
    "/filters",
    summary="Get available filter options for the report list",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report_filters(
    workspace_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns distinct values for filter dropdowns: statuses, report types, and report owners."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    conditions = [Report.tenant_id == tenant_id, Report.is_deleted == False]
    if workspace_id:
        conditions.append(Report.workspace_id == workspace_id)

    # Distinct report_type values (excel, pdf, both)
    type_stmt = select(Report.report_type).where(*conditions).distinct()
    type_res = await db.execute(type_stmt)
    categories = [r[0] for r in type_res.all() if r[0]]

    # Distinct statuses (queued, generating, ready, error, etc.)
    status_stmt = select(Report.status).where(*conditions).distinct()
    status_res = await db.execute(status_stmt)
    statuses = [r[0] for r in status_res.all() if r[0]]

    # The members who created reports
    creator_ids = await db.scalars(
        select(Report.created_by_id).where(*conditions).distinct(),
    )
    creators = await users_by_id(db, creator_ids.all())
    owners = [
        {"id": str(u.id), "name": u.full_name or str(u.id)} for u in creators.values()
    ]

    return {
        "status": "success",
        "data": {
            "categories": categories,
            "statuses": statuses,
            "owners": owners,
            "departments": [],  # Not tracked on reports yet
        },
    }


@router.get(
    "", summary="List Reports", dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def list_reports(
    search: str | None = None,
    status: str | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)

    base_conditions = [Report.tenant_id == tenant_id, Report.is_deleted == False]

    # Strict Workspace Enforcement
    if current_user.role not in ["org_admin", "owner"]:
        if not workspace:
            raise HTTPException(status_code=403, detail="Workspace context required.")
        base_conditions.append(Report.workspace_id == workspace.id)
    elif workspace:
        base_conditions.append(Report.workspace_id == workspace.id)

    stmt = select(Report).where(*base_conditions).order_by(desc(Report.created_at))

    if search:
        stmt = stmt.where(Report.title.ilike(f"%{search}%"))

    if status and status != "all":
        stmt = stmt.where(Report.status == status)

    # For pagination metadata, construct a count query
    count_stmt = select(func.count(Report.id)).where(*base_conditions)
    if search:
        count_stmt = count_stmt.where(Report.title.ilike(f"%{search}%"))
    if status and status != "all":
        count_stmt = count_stmt.where(Report.status == status)

    count_res = await db.execute(count_stmt)
    total_count = count_res.scalar() or 0
    total_pages = (total_count + limit - 1) // limit if limit > 0 else 1

    stmt = stmt.offset(skip).limit(limit)
    res = await db.execute(stmt)
    reports = res.scalars().all()

    data = []
    for r in reports:
        data.append(
            {
                "id": str(r.id),
                "title": r.title,
                "status": r.status,
                "report_type": r.report_type,
                "category": (
                    r.generation_config.get("category", "Standard")
                    if r.generation_config
                    else "Standard"
                ),
                "created_at": r.created_at.isoformat(),
                "output_size_bytes": r.output_size_bytes or 0,
                "dataset_id": str(r.dataset_id) if r.dataset_id else None,
                # Lets the page offer "Delete" to people who may only delete their own
                "created_by_id": str(r.created_by_id) if r.created_by_id else None,
            },
        )

    return {
        "status": "success",
        "data": data,
        "meta": {
            "total": total_count,
            "total_pages": total_pages,
            "page": (skip // limit) + 1,
            "limit": limit,
        },
    }


@router.get(
    "/{report_id}/preview",
    summary="Get Report Preview",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report_preview(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    from app.repositories.report import ReportRepository

    repo = ReportRepository(db)
    report = await repo.get_tenant_report(tenant_id_or_403(current_user.tenant_id), report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    config = report.generation_config or {}
    blueprint = report.ai_blueprint or {}

    return {
        "status": "success",
        "data": {
            "id": str(report.id),
            "title": report.title,
            "description": config.get("objective", "No description available."),
            "category": config.get("category", "Standard"),
            "status": report.status,
            "department": config.get("department", "General"),
            "owner": "System" if report.created_by_id is None else "User",
            "created_at": report.created_at.isoformat(),
            "updated_at": report.updated_at.isoformat(),
            "data_freshness": "Real-time",
            "ai_generated": bool(report.ai_blueprint),
            "output_url": report.output_url,
            "widgets": blueprint.get("charts", []),
        },
    }


@router.get(
    "/{report_id}/insights",
    summary="Get Report Insights",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
@limiter.limit("5/minute")
async def get_report_insights(
    request: Request,
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    import json

    from app.repositories.report import ReportRepository
    from app.services.ai_service import AIService

    repo = ReportRepository(db)
    report = await repo.get_tenant_report(tenant_id_or_403(current_user.tenant_id), report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    # Reports made from the facts keep their checked notes: no new AI call is needed
    from app.services.insight.reports import notes

    saved = notes(report.ai_blueprint or {})
    if saved is not None:
        return {"status": "success", "data": saved}

    try:
        ai = AIService(db)
        prompt = f"""Analyze the report {report.title} and return EXACTLY a JSON object with this exact schema (NO markdown formatting, just raw JSON):
{{
  "executive_summary": "A comprehensive executive summary of this report.",
  "key_findings": ["Finding 1", "Finding 2", "Finding 3"],
  "trends": ["Trend 1", "Trend 2"],
  "anomalies": ["Anomaly 1", "Anomaly 2"],
  "risks": ["Risk 1", "Risk 2"],
  "opportunities": ["Opportunity 1", "Opportunity 2"],
  "recommendations": ["Recommendation 1", "Recommendation 2"]
}}"""
        res = await ai.copilot_chat(
            question=prompt, dataset_id=report.dataset_id, actor=current_user,
        )

        # Try to parse the answer as JSON
        content = res.get("answer", "")
        if content.startswith("```json"):
            content = content.replace("```json", "").replace("```", "").strip()

        try:
            data = json.loads(content)
        except ValueError:
            data = None
        # Never made-up notes: without a readable answer the page says that it did not work
        if not isinstance(data, dict):
            raise HTTPException(
                status_code=502, detail="AI could not write notes this time. Please try again.",
            )

        return {"status": "success", "data": data}
    except HTTPException:
        raise
    except Exception:
        logger.exception("Report notes failed")
        raise HTTPException(
            status_code=500, detail="AI could not write notes this time. Please try again.",
        )


@router.get(
    "/{report_id}/related",
    summary="Get Related Assets",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report_related(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    from app.repositories.report import ReportRepository

    repo = ReportRepository(db)
    report = await repo.get_tenant_report(tenant_id_or_403(current_user.tenant_id), report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    assets = []
    if report.dataset_id:
        from app.repositories.dataset import DatasetRepository

        ds_repo = DatasetRepository(db)
        ds = await ds_repo.get_tenant_dataset(tenant_id_or_403(current_user.tenant_id), report.dataset_id)
        if ds:
            assets.append({"id": str(ds.id), "name": ds.name, "type": "dataset"})

    return {"status": "success", "data": assets}


@router.get(
    "/activities",
    summary="Get Reports Activity",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report_activities(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)

        # AuditLog has no workspace_id column — filter by tenant + action only
        audit_conditions = [
            AuditLog.tenant_id == tenant_id,
            AuditLog.action.like("report.%"),
        ]

        audit_stmt = (
            select(AuditLog)
            .where(*audit_conditions)
            .order_by(desc(AuditLog.created_at))
            .offset(skip)
            .limit(limit)
        )

        audit_res = await db.execute(audit_stmt)
        logs = audit_res.scalars().all()
        # Who did it and to which report, so the list can say it in words
        people = await users_by_id(db, (log.user_id for log in logs))
        report_ids = set()
        for log in logs:
            try:
                report_ids.add(uuid.UUID(log.resource_id or ""))
            except ValueError:
                pass
        titles = {}
        if report_ids:
            rows = await db.execute(
                select(Report.id, Report.title).where(
                    Report.id.in_(report_ids), Report.tenant_id == tenant_id,
                ),
            )
            titles = {str(row.id): row.title for row in rows}
        audit_logs = []
        for log in logs:
            person = people.get(log.user_id)
            audit_logs.append(
                {
                    "id": str(log.id),
                    "action": log.action,
                    "created_at": log.created_at.isoformat(),
                    "type": "audit",
                    "user": (person.full_name or person.email) if person else None,
                    "report": titles.get(log.resource_id or ""),
                },
            )

        return {"status": "success", "data": {"audit_logs": audit_logs}}
    except HTTPException:
        raise
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error: {e!s}")


@router.post(
    "/schedules",
    response_model=ReportScheduleResponse,
    summary="Create a Report Schedule",
    dependencies=[Depends(RequirePermission("REPORT_SCHEDULE"))],
)
async def create_schedule(
    req: ReportScheduleCreate,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    from croniter import croniter

    tenant_id = tenant_id_or_403(current_user.tenant_id)

    # Verify dataset exists
    stmt = select(Dataset).where(
        Dataset.id == req.dataset_id, Dataset.tenant_id == tenant_id,
    )
    res = await db.execute(stmt)
    dataset = res.scalars().first()
    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found")

    if not croniter.is_valid(req.cron_expression):
        raise HTTPException(status_code=400, detail="Invalid cron expression")

    next_run = croniter(req.cron_expression, datetime.now(timezone.utc)).get_next(
        datetime,
    )

    schedule = ReportSchedule(
        tenant_id=tenant_id,
        created_by_id=current_user.id,
        name=req.name,
        dataset_id=dataset.id,
        report_type=req.report_type,
        report_category=req.report_category,
        cron_expression=req.cron_expression,
        export_format=req.export_format,
        email_recipients=(
            ",".join(req.email_recipients) if req.email_recipients else None
        ),
        next_run_at=next_run,
    )
    db.add(schedule)
    await db.commit()
    await db.refresh(schedule)

    await ws_manager.publish_tenant_event(
        str(tenant_id),
        "schedule_created",
        {"schedule_id": str(schedule.id), "name": schedule.name},
    )

    return schedule


@router.get(
    "/schedules",
    summary="List Report Schedules",
    dependencies=[Depends(RequirePermission("REPORT_SCHEDULE"))],
)
async def list_schedules(
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = (
        select(ReportSchedule)
        .where(ReportSchedule.tenant_id == tenant_id)
        .order_by(desc(ReportSchedule.created_at))
    )
    res = await db.execute(stmt)
    schedules = res.scalars().all()
    # Return wrapped envelope so frontend service can unwrap .data
    return {
        "status": "success",
        "data": [
            {
                "id": str(s.id),
                "name": s.name,
                "dataset_id": str(s.dataset_id),
                "report_type": s.report_type,
                "report_category": s.report_category,
                "cron_expression": s.cron_expression,
                "is_active": s.is_active,
                "next_run_at": s.next_run_at.isoformat() if s.next_run_at else None,
                "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in schedules
        ],
    }


@router.patch(
    "/schedules/{schedule_id}/toggle",
    response_model=ReportScheduleResponse,
    summary="Toggle Schedule",
    dependencies=[Depends(RequirePermission("REPORT_SCHEDULE"))],
)
async def toggle_schedule(
    schedule_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(ReportSchedule).where(
        ReportSchedule.id == schedule_id, ReportSchedule.tenant_id == tenant_id,
    )
    res = await db.execute(stmt)
    schedule = res.scalars().first()
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    schedule.is_active = not schedule.is_active
    await db.commit()
    await db.refresh(schedule)

    await ws_manager.publish_tenant_event(
        str(tenant_id),
        "schedule_updated",
        {"schedule_id": str(schedule.id), "is_active": schedule.is_active},
    )

    return schedule


@router.delete(
    "/schedules/{schedule_id}",
    status_code=204,
    summary="Delete Schedule",
    dependencies=[Depends(RequirePermission("REPORT_SCHEDULE"))],
)
async def delete_schedule(
    schedule_id: uuid.UUID,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(ReportSchedule).where(
        ReportSchedule.id == schedule_id, ReportSchedule.tenant_id == tenant_id,
    )
    res = await db.execute(stmt)
    schedule = res.scalars().first()
    if not schedule:
        raise HTTPException(status_code=404, detail="Schedule not found")

    await db.delete(schedule)
    await db.commit()

    await ws_manager.publish_tenant_event(
        str(tenant_id), "schedule_deleted", {"schedule_id": str(schedule_id)},
    )



@router.get("/bookmarks", summary="Get Bookmarked Report IDs")
async def get_bookmarked_reports(
    current_user: User = Depends(RequirePermission("REPORT_VIEW")),
    db: AsyncSession = Depends(get_db),
):
    try:
        stmt = select(ReportBookmark.report_id).where(
            ReportBookmark.user_id == current_user.id,
        )
        res = await db.execute(stmt)
        bookmarked_ids = [str(r) for r in res.scalars().all()]
        return {"status": "success", "data": bookmarked_ids}
    except Exception:
        raise HTTPException(
            status_code=500, detail="An error occurred while fetching bookmarks.",
        )


@router.post("/{report_id}/bookmark", summary="Toggle Bookmark")
async def toggle_report_bookmark(
    report_id: uuid.UUID,
    current_user: User = Depends(RequirePermission("REPORT_VIEW")),
    db: AsyncSession = Depends(get_db),
):
    try:
        stmt = select(ReportBookmark).where(
            ReportBookmark.user_id == current_user.id,
            ReportBookmark.report_id == report_id,
        )
        res = await db.execute(stmt)
        existing = res.scalar()

        if existing:
            await db.delete(existing)
            await db.commit()
            return {
                "status": "success",
                "data": {
                    "report_id": str(report_id),
                    "is_bookmarked": False,
                    "message": "Bookmark removed",
                },
            }
        new_bookmark = ReportBookmark(
            user_id=current_user.id,
            report_id=report_id,
            tenant_id=current_user.tenant_id,
        )
        db.add(new_bookmark)
        await db.commit()
        return {
            "status": "success",
            "data": {
                "report_id": str(report_id),
                "is_bookmarked": True,
                "message": "Bookmark added",
            },
        }
    except Exception:
        await db.rollback()
        raise HTTPException(status_code=500, detail="Failed to toggle bookmark")


@router.get(
    "/{report_id}",
    summary="Get Report Details",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def get_report(
    report_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)

    base_conditions = [
        Report.id == report_id,
        Report.tenant_id == tenant_id,
        Report.is_deleted == False,
    ]

    # Strict Workspace Enforcement
    # If the user is an analyst, they shouldn't be able to access cross-workspace reports by ID.
    # We must enforce workspace_id if it's passed, or if the user is not an admin, we verify the report belongs to a workspace they are in.
    # (Since we only pass workspace via header, we require it for non-admins)
    if current_user.role not in ["org_admin", "owner"]:
        workspace = await get_current_workspace(
            request.headers.get("x-workspace-id"), current_user, db,
        )
        if not workspace:
            raise HTTPException(
                status_code=403,
                detail="Workspace context required to access this report.",
            )
        base_conditions.append(Report.workspace_id == workspace.id)

    stmt = select(Report).where(*base_conditions)
    res = await db.execute(stmt)
    report = res.scalars().first()

    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    return {
        "status": "success",
        "data": {
            "id": str(report.id),
            "title": report.title,
            "status": report.status,
            "report_type": report.report_type,
            "category": (
                report.generation_config.get("category", "Standard")
                if report.generation_config
                else "Standard"
            ),
            "created_at": report.created_at.isoformat(),
            "output_size_bytes": report.output_size_bytes or 0,
            "dataset_id": str(report.dataset_id) if report.dataset_id else None,
            "ai_blueprint": report.ai_blueprint,
        },
    }


async def build_statistics_report(
    tenant_id: uuid.UUID,
    report_id: uuid.UUID,
    user_id: uuid.UUID,
    dataset_id: uuid.UUID,
):
    """Real AI report generation using Pandas data pipeline."""
    from app.db.session import AsyncSessionLocal
    from app.models.dataset import Dataset, DatasetFileType
    async with AsyncSessionLocal() as db:
        # Get Dataset
        stmt_d = select(Dataset).where(
            Dataset.id == dataset_id, Dataset.tenant_id == tenant_id,
        )
        res_d = await db.execute(stmt_d)
        dataset = res_d.scalars().first()

        if not dataset:
            return

        # Get Report
        stmt_r = select(Report).where(
            Report.id == report_id, Report.tenant_id == tenant_id,
        )
        res_r = await db.execute(stmt_r)
        report = res_r.scalars().first()

        if not report:
            return

        try:
            # 1. Download file bytes
            file_bytes = await download_file_bytes(DATASETS_BUCKET, dataset.file_url)

            # 2. Parse with Pandas
            file_buffer = io.BytesIO(file_bytes)
            if dataset.file_type == DatasetFileType.csv:
                df = pd.read_csv(file_buffer)
            elif dataset.file_type == DatasetFileType.xlsx:
                df = pd.read_excel(file_buffer)
            elif dataset.file_type == DatasetFileType.json:
                df = pd.read_json(file_buffer)
            else:
                df = pd.read_csv(file_buffer)

            # 3. Compute dynamic stats
            num_rows = len(df)
            num_cols = len(df.columns)
            missing_cells = int(df.isnull().sum().sum())
            total_cells = num_rows * num_cols
            missing_pct = (
                round((missing_cells / total_cells) * 100, 2) if total_cells else 0
            )

            # 4. Generate AI Insights based on real data
            insights = []
            if missing_pct > 5:
                insights.append(
                    {
                        "Type": "Data Quality Warning",
                        "Description": f"Dataset has {missing_pct}% missing values across {missing_cells} cells.",
                    },
                )
            else:
                insights.append(
                    {
                        "Type": "Data Quality check",
                        "Description": f"Excellent data health: only {missing_pct}% missing values.",
                    },
                )

            numeric_cols = df.select_dtypes(include="number").columns.tolist()
            if numeric_cols:
                top_col = numeric_cols[0]
                mean_val = round(df[top_col].mean(), 2)
                insights.append(
                    {
                        "Type": "Statistical Mean",
                        "Description": f"The average value for '{top_col}' is {mean_val}.",
                    },
                )

            cat_cols = df.select_dtypes(include=["object", "category"]).columns.tolist()
            if cat_cols:
                top_cat = cat_cols[0]
                unique_vals = df[top_cat].nunique()
                insights.append(
                    {
                        "Type": "Categorical Diversity",
                        "Description": f"Column '{top_cat}' contains {unique_vals} unique categories.",
                    },
                )

            # 5. Export back to an in-memory .xlsx file
            output = io.BytesIO()
            summary_df = pd.DataFrame(
                [
                    {"Metric": "Dataset Name", "Value": dataset.name},
                    {"Metric": "Total Rows", "Value": num_rows},
                    {"Metric": "Total Columns", "Value": num_cols},
                    {"Metric": "Total Missing Cells", "Value": missing_cells},
                ],
            )

            insights_df = pd.DataFrame(insights)
            columns_df = pd.DataFrame(
                {
                    "Column Name": df.columns,
                    "Data Type": [str(x) for x in df.dtypes],
                    "Missing Values": df.isnull().sum().values,
                },
            )

            # pandas' bundled hints reject BytesIO (truncate signature); it works at runtime.
            with pd.ExcelWriter(output, engine="openpyxl") as writer:  # pyright: ignore[reportArgumentType]
                summary_df.to_excel(writer, sheet_name="Data Summary", index=False)
                insights_df.to_excel(writer, sheet_name="Insights", index=False)
                columns_df.to_excel(writer, sheet_name="Column Schema", index=False)

            output_bytes = output.getvalue()

            # 6. Upload output to REPORTS_BUCKET
            safe_title = (
                "".join(
                    [c for c in report.title if c.isalpha() or c.isdigit() or c == " "],
                )
                .rstrip()
                .replace(" ", "_")
            )
            filename = f"{safe_title}.xlsx"

            r_path = report_storage_path(tenant_id, report.id, filename)
            uploaded_path = await upload_file(
                REPORTS_BUCKET,
                output_bytes,
                r_path,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )

            report.status = ReportStatus.ready
            report.output_size_bytes = len(output_bytes)
            report.progress = 100

            # Deep copy or assign new dict so SQLAlchemy detects the change to JSONB
            new_config = dict(report.generation_config or {})
            new_config["output_file_url"] = uploaded_path
            report.generation_config = new_config

            audit = AuditLog(
                tenant_id=tenant_id,
                user_id=user_id,
                action="report.generated",
                resource_type="report",
                resource_id=str(report.id),
                ip_address=None,  # IP not available in background task context
            )
            db.add(audit)

            await db.commit()

        except Exception as exc:
            import traceback

            traceback.print_exc()
            report.status = ReportStatus.error
            report.error_message = str(exc)[:500]
            await db.commit()


@router.post(
    "/generate",
    summary="Generate Report",
    dependencies=[Depends(RequirePermission("REPORT_CREATE"))],
)
@limiter.limit("2/minute")
async def generate_report(
    req: GenerateReportRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)

    # Phase 5: Quota Enforcement
    from app.services.entitlements import BillingResource, check_quota, get_usage


    tenant = found(await db.scalar(select(Tenant).where(Tenant.id == tenant_id)), "Organization")
    usage = await get_usage(tenant, db)
    quota = check_quota(tenant, usage, BillingResource.REPORTS)
    if not quota.allowed:
        raise HTTPException(
            status_code=402,
            detail="Reports quota exceeded for your organization's plan.",
        )

    d_conditions = [Dataset.id == req.dataset_id, Dataset.tenant_id == tenant_id]
    if current_user.role not in ["org_admin", "owner"]:
        if not workspace:
            raise HTTPException(status_code=403, detail="Workspace context required.")
        d_conditions.append(Dataset.workspace_id == workspace.id)
    elif workspace:
        d_conditions.append(Dataset.workspace_id == workspace.id)

    d_stmt = select(Dataset).where(*d_conditions)
    d_res = await db.execute(d_stmt)
    dataset = d_res.scalars().first()
    if not dataset:
        raise HTTPException(status_code=404, detail="Dataset not found")

    r = Report(
        tenant_id=tenant_id,
        workspace_id=dataset.workspace_id,
        dataset_id=dataset.id,
        created_by_id=current_user.id,
        title=req.title,
        report_type=req.report_type,
        status=ReportStatus.generating,
        generation_config={"category": req.report_category},
    )
    db.add(r)

    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action=f"report.{req.report_category}.started",
        resource_type="report",
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    await db.refresh(r)

    await ws_manager.publish_tenant_event(
        str(tenant_id),
        "report_created",
        {"report_id": str(r.id), "title": r.title, "status": r.status},
    )

    # Dispatch Celery tasks dynamically based on report_category
    if req.report_category == "executive":
        generate_executive_summary_task.delay(
            str(tenant_id), str(r.id), str(dataset.id),
        )
    elif req.report_category == "ai-insight":
        generate_ai_analysis_task.delay(str(tenant_id), str(r.id), str(dataset.id))
    elif req.report_category == "dashboard":
        generate_bi_dashboard_task.delay(str(tenant_id), str(r.id), str(dataset.id))
    elif req.report_category == "forecast":
        generate_trend_forecast_task.delay(str(tenant_id), str(r.id), str(dataset.id))
    elif req.report_category == "excel" or req.report_type == ReportType.excel:
        generate_excel_report_task.delay(str(r.id))
    else:
        # Every other category: a workbook with the statistics of the dataset (no AI)
        background_tasks.add_task(
            build_statistics_report, tenant_id, r.id, current_user.id, dataset.id,
        )

    return {
        "status": "success",
        "message": "Report generation started",
        "report_id": str(r.id),
    }


# Action → the real-time event the frontend listens for
REPORT_ACTION_EVENTS = {
    "delete": "report_deleted",
    "archive": "report_archived",
    "duplicate": "report_created",
}


async def get_accessible_report(
    report_id: uuid.UUID, request: Request, user: User, db: AsyncSession,
) -> Report:
    """Load a report of the user's organization, limited to the active workspace
    for everyone but admins.
    """
    conditions = [
        Report.id == report_id,
        Report.tenant_id == user.tenant_id,
        Report.is_deleted == False,
    ]
    if user.role not in ["org_admin", "owner"]:
        workspace = await get_current_workspace(
            request.headers.get("x-workspace-id"), user, db,
        )
        if not workspace:
            raise HTTPException(status_code=403, detail="Workspace context required.")
        conditions.append(Report.workspace_id == workspace.id)

    report = await db.scalar(select(Report).where(*conditions))
    if not report:
        raise HTTPException(
            status_code=404, detail="Report not found or access denied",
        )
    return report


def stored_report_path(report: Report) -> str | None:
    """Storage path of the generated file. Older reports only saved a signed URL
    (which expires after a day), so the path is taken out of the URL.
    """
    location = (report.generation_config or {}).get(
        "output_file_url",
    ) or report.output_url
    if not location:
        return None
    path = unquote(urlsplit(location).path)
    start = path.find(f"{report.tenant_id}/")
    # Never read outside the organization's own folder
    if start < 0 or ".." in path.split("/"):
        return None
    return path[start:]


@router.post(
    "/query",
    summary="Run a Report Builder query",
    dependencies=[Depends(RequirePermission("DATASET_QUERY"))],
)
async def run_report_query(
    req: ReportQueryRequest,
    current_user: User = Depends(get_current_active_tenant_user),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    if not workspace and current_user.role not in ["org_admin", "owner"]:
        raise HTTPException(status_code=403, detail="Workspace context required.")
    try:
        result = await ReportQueryService(db).execute_query(
            req.dataset_id,
            req.model_dump(exclude={"dataset_id"}),
            current_user,
            workspace_id=workspace.id if workspace else None,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"status": "success", "data": result}


@router.post(
    "/{report_id}/export",
    summary="Export a report as CSV, JSON or PDF",
    dependencies=[Depends(RequirePermission("REPORT_EXPORT"))],
)
async def export_report(
    report_id: uuid.UUID,
    req: ReportExportRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    report = await get_accessible_report(report_id, request, current_user, db)
    if not report.ai_blueprint:
        raise HTTPException(status_code=404, detail="Report data not ready")

    try:
        export = await asyncio.to_thread(
            ReportExportService.generate_export, report, req.format_type,
        )
    except PdfUnavailableError:
        raise HTTPException(
            status_code=503,
            detail="PDF export is not available on this server. Please use CSV or JSON.",
        )

    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            action="report.export",
            resource_type="report",
            resource_id=str(report.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
            extra_metadata={"format": req.format_type},
        ),
    )
    await db.commit()
    return Response(
        content=export["content"],
        media_type=export["content_type"],
        headers={
            "Content-Disposition": f'attachment; filename*=UTF-8\'\'{quote(export["filename"])}',
        },
    )


@router.post(
    "/{report_id}/action/{action_type}",
    summary="Perform Action on Report",
    dependencies=[Depends(RequirePermission("REPORT_VIEW"))],
)
async def report_action(
    report_id: uuid.UUID,
    action_type: str,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        if action_type not in REPORT_ACTION_EVENTS:
            raise HTTPException(status_code=400, detail="Unknown report action.")
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        r = await get_accessible_report(report_id, request, current_user, db)

        # RBAC and Ownership check
        if not current_user.is_owner:
            user_perms = current_user.permissions
            if action_type == "duplicate":
                allowed = "REPORT_CREATE" in user_perms
            else:
                allowed = "REPORT_DELETE" in user_perms or (
                    "REPORT_DELETE_OWN" in user_perms
                    and r.created_by_id == current_user.id
                )
            if not allowed:
                raise HTTPException(
                    status_code=403,
                    detail=f"You do not have permission to {action_type} this report.",
                )

        if action_type == "delete":
            r.is_deleted = True
            r.deleted_at = datetime.now(timezone.utc)
        elif action_type == "archive":
            r.status = "archived"
        elif action_type == "duplicate":
            # A copy is complete right away: nothing regenerates it, so it needs the
            # original's result. Its file is shared with the original.
            if r.status in (ReportStatus.queued, ReportStatus.generating):
                raise HTTPException(
                    status_code=409, detail="Please wait until the report is ready.",
                )
            duplicate = Report(
                tenant_id=tenant_id,
                workspace_id=r.workspace_id,
                dataset_id=r.dataset_id,
                created_by_id=current_user.id,
                title=f"{r.title} (Copy)",
                report_type=r.report_type,
                status=r.status,
                progress=r.progress,
                ai_blueprint=r.ai_blueprint,
                output_url=r.output_url,
                output_size_bytes=r.output_size_bytes,
                error_message=r.error_message,
                generation_config=dict(r.generation_config or {}),
                ai_tokens_used=0,
            )
            db.add(duplicate)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action=f"report.{action_type}",
            resource_type="report",
            resource_id=str(r.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)
        await db.commit()

        await ws_manager.publish_tenant_event(
            str(tenant_id), REPORT_ACTION_EVENTS[action_type], {"report_id": str(r.id)},
        )

        return {"status": "success", "message": f"Action {action_type} completed"}

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")




@router.get(
    "/{report_id}/download",
    summary="Download Report File",
    dependencies=[Depends(RequirePermission("REPORT_EXPORT"))],
)
async def download_report(
    report_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        report = await get_accessible_report(report_id, request, current_user, db)

        file_bytes = None
        path = stored_report_path(report)
        if path:
            try:
                file_bytes = await download_file_bytes(REPORTS_BUCKET, path)
            except Exception as dl_err:
                logger.warning(
                    f"[download_report] Stored file not readable for report "
                    f"{report.id}: {dl_err} — falling back to blueprint",
                )

        # No stored file: make the workbook again from the report's dataset
        if not file_bytes:
            from app.services.insight.reports import rebuild_workbook

            if not report.ai_blueprint:  # not made yet
                raise HTTPException(status_code=404, detail="Report data not ready")
            try:
                file_bytes = await rebuild_workbook(db, report)
            except LookupError:
                raise HTTPException(status_code=404, detail="The dataset of this report no longer exists.")
        output = io.BytesIO(file_bytes)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="report.download",
            resource_type="report",
            resource_id=str(report.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)
        await db.commit()

        safe_title = (
            "".join([c for c in report.title if c.isalpha() or c.isdigit() or c == " "])
            .rstrip()
            .replace(" ", "_")
        )
        filename = quote(f"{safe_title}_{report.id}.xlsx")

        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            # RFC 5987: titles may contain characters that plain headers cannot carry
            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
        )

    except HTTPException:
        raise
    except Exception:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=500, detail="Failed to generate or download report",
        )
