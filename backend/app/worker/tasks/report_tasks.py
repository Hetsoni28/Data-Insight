"""Background job for the Excel report. It is made like every other report kind
(app/services/insight/reports.py), with all workbook sheets."""

from celery import shared_task

from app.services.insight.reports import run_report


@shared_task(bind=True, name="report.generate_excel")
def generate_excel_report_task(self, report_id: str):
    import asyncio

    asyncio.run(_run_excel_pipeline(self, report_id))


async def _run_excel_pipeline(task, report_id: str, session_factory=None):
    await run_report(report_id, "excel", session_factory)
