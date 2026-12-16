"""Emails a finished scheduled report to the people on its schedule."""

from __future__ import annotations

import asyncio
import html
import uuid

from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.storage import REPORTS_BUCKET, download_file_bytes
from app.models.report import Report, ReportStatus
from app.models.report_schedule import ReportSchedule
from app.services.email import send_report_email
from app.services.report_export_service import PdfUnavailableError, ReportExportService

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def deliver_scheduled_report(db: AsyncSession, report: Report) -> int:
    """Email the report if a schedule created it. Returns how many emails were sent.

    Call this once the report is ready. A delivery problem never fails the report.
    """
    try:
        return await _deliver(db, report)
    except Exception as exc:
        logger.exception(f"[Schedules] Report {report.id} was not emailed: {exc}")
        return 0


async def _deliver(db: AsyncSession, report: Report) -> int:
    schedule_id = (report.generation_config or {}).get("schedule_id")
    if not schedule_id or report.status != ReportStatus.ready:
        return 0

    schedule = await db.get(ReportSchedule, uuid.UUID(schedule_id))
    if not schedule or schedule.tenant_id != report.tenant_id:
        return 0
    recipients = [e.strip() for e in (schedule.email_recipients or "").split(",")]
    recipients = [e for e in recipients if e]
    if not recipients:
        return 0

    attachments = await _attachments(report, schedule.export_format or "pdf")
    body = (
        f"<h2>{html.escape(schedule.name)}</h2>"
        f"<p>Your scheduled report <b>{html.escape(report.title)}</b> is ready.</p>"
    )
    if not attachments:
        body += "<p>Please sign in to Data Insight to open it.</p>"

    sent = 0
    for recipient in recipients:
        # One email each, so recipients do not see each other's address
        sent += await send_report_email(
            recipient, f"Scheduled report: {schedule.name}", body, attachments,
        )
    logger.info(f"[Schedules] Report {report.id}: {sent}/{len(recipients)} emails sent")
    return sent


async def _attachments(report: Report, export_format: str) -> list[tuple[str, bytes, str]]:
    """The report's own files as (filename, content, content type)."""
    files = []
    want_excel = export_format in ("excel", "both")

    if export_format in ("pdf", "both"):
        try:
            export = await asyncio.to_thread(
                ReportExportService.generate_export, report, "pdf",
            )
            files.append((export["filename"], export["content"], export["content_type"]))
        except PdfUnavailableError:
            logger.warning("[Schedules] PDF is not available here, sending Excel instead")
            want_excel = True

    path = (report.generation_config or {}).get("output_file_url")
    if want_excel and path:
        try:
            content = await download_file_bytes(REPORTS_BUCKET, path)
            files.append((path.rsplit("/", 1)[-1], content, XLSX))
        except Exception as exc:
            logger.warning(f"[Schedules] Excel file of {report.id} not attached: {exc}")
    return files
