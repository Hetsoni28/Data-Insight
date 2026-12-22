"""Background jobs for the executive, AI insight, dashboard and forecast reports.

All report kinds are made the same way (app/services/insight/reports.py); the job
names stay as they are because schedules and queued jobs use them.
"""

from asgiref.sync import async_to_sync

from app.db.session import AsyncSessionLocal
from app.services.insight.reports import run_report
from app.worker.celery_app import celery_app


async def _process_ai_report(tenant_id: str, report_id: str, dataset_id: str, report_category: str):
    """The report's own tenant and dataset are used; the ids are kept for old queued jobs."""
    await run_report(report_id, report_category, AsyncSessionLocal)


@celery_app.task(name="generate_executive_summary")
def generate_executive_summary_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "executive")


@celery_app.task(name="generate_ai_analysis")
def generate_ai_analysis_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "ai-insight")


@celery_app.task(name="generate_bi_dashboard")
def generate_bi_dashboard_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "dashboard")


@celery_app.task(name="generate_trend_forecast")
def generate_trend_forecast_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "forecast")
