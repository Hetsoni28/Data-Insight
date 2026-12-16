"""Creates the reports whose schedule is due. They are emailed when they are ready
(see app/services/report_delivery.py).
"""

import uuid
from datetime import datetime, timezone

from croniter import croniter
from loguru import logger
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.router import (
    dedicated_tenant_ids,
    from_dedicated_databases,
    tenant_route,
)
from app.db.session import current_route
from app.models.dataset import Dataset
from app.models.report import Report, ReportStatus
from app.models.report_schedule import ReportSchedule
from app.models.tenant import Tenant
from app.worker.celery_app import celery_app
from app.worker.tasks.ai_report_tasks import (
    generate_ai_analysis_task,
    generate_bi_dashboard_task,
    generate_executive_summary_task,
    generate_trend_forecast_task,
)
from app.worker.tasks.report_tasks import generate_excel_report_task


def _dispatch(report: Report, category: str) -> None:
    tasks = {
        "executive": generate_executive_summary_task,
        "ai-insight": generate_ai_analysis_task,
        "dashboard": generate_bi_dashboard_task,
        "forecast": generate_trend_forecast_task,
    }
    if category in tasks:
        tasks[category].delay(
            str(report.tenant_id), str(report.id), str(report.dataset_id),
        )
    elif category == "excel":
        generate_excel_report_task.delay(str(report.id))
    else:
        raise ValueError(f"Unsupported report category: {category}")


async def _run_schedule(db: AsyncSession, schedule_id: uuid.UUID, now: datetime) -> None:
    schedule = await db.get(ReportSchedule, schedule_id)
    if not schedule or not schedule.is_active:
        return

    route = current_route.get()
    if not route or route.tenant_id != schedule.tenant_id:
        # The content has just been moved; this is the copy that was left behind
        return
    if route.read_only:
        return  # being moved right now: tried again in a minute

    dataset = await db.scalar(
        select(Dataset).where(
            Dataset.id == schedule.dataset_id,
            Dataset.tenant_id == schedule.tenant_id,
            Dataset.is_deleted == False,
        ),
    )
    if not dataset or not croniter.is_valid(schedule.cron_expression):
        schedule.is_active = False
        await db.commit()
        logger.warning(
            f"[Schedules] {schedule_id} switched off: "
            f"{'invalid timing' if dataset else 'its dataset was deleted'}",
        )
        return

    # Move the next run forward before starting. Only one worker can win this
    # update, and a run that fails is not repeated every minute.
    claimed = await db.execute(
        update(ReportSchedule)
        .where(
            ReportSchedule.id == schedule_id,
            ReportSchedule.next_run_at == schedule.next_run_at,
        )
        .values(
            last_run_at=now,
            next_run_at=croniter(schedule.cron_expression, now).get_next(datetime),
        )
        .execution_options(synchronize_session=False),
    )
    await db.commit()
    if claimed.rowcount != 1:
        return

    tenant = await db.get(Tenant, schedule.tenant_id)
    if not tenant or tenant.is_deleted or tenant.is_suspended or not tenant.is_active:
        return

    report = Report(
        tenant_id=schedule.tenant_id,
        workspace_id=dataset.workspace_id,
        dataset_id=dataset.id,
        created_by_id=schedule.created_by_id,
        title=f"{schedule.name} ({now.strftime('%Y-%m-%d %H:%M')})",
        report_type=schedule.report_type,
        status=ReportStatus.generating,
        generation_config={
            "category": schedule.report_category,
            "schedule_id": str(schedule.id),
        },
    )
    db.add(report)
    await db.commit()

    try:
        _dispatch(report, schedule.report_category)
    except Exception as exc:
        # Without this the report would stay on "generating" forever
        report.status = ReportStatus.error
        report.error_message = f"The report could not be started: {exc}"[:500]
        await db.commit()
        raise


async def _process_schedules_async() -> None:
    from app.db.session import AsyncSessionLocal

    now = datetime.now(timezone.utc)

    async def find_due(session: AsyncSession):
        query = select(ReportSchedule.id, ReportSchedule.tenant_id).where(
            ReportSchedule.is_active == True, ReportSchedule.next_run_at <= now,
        )
        return (await session.execute(query)).all()

    async with AsyncSessionLocal() as db:
        shared = await find_due(db)
        dedicated = await from_dedicated_databases(db, find_due)
        dedicated_ids = set(await dedicated_tenant_ids(db))
    due = [row for row in shared if row.tenant_id not in dedicated_ids]
    due += [row for rows in dedicated.values() for row in rows]

    for schedule_id, tenant_id in due:
        # A problem in one schedule must not stop the other customers' reports
        try:
            async with AsyncSessionLocal() as db, tenant_route(tenant_id, db):
                await _run_schedule(db, schedule_id, now)
        except Exception as exc:
            logger.exception(f"[Schedules] {schedule_id} failed: {exc}")


@celery_app.task(name="app.worker.tasks.schedule_tasks.process_scheduled_reports")
def process_scheduled_reports():
    """Polled every minute by Celery beat to execute due reports."""
    from asgiref.sync import async_to_sync

    async_to_sync(_process_schedules_async)()
