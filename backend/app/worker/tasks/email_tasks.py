# app/worker/tasks/email_tasks.py
"""Celery email tasks — background email delivery.

These tasks delegate to app.services.email which handles the actual
Resend API call. Running email sends in a Celery worker means a slow
Resend API never blocks an API response.

Usage:
    from app.worker.tasks.email_tasks import send_verification_email_task
    send_verification_email_task.delay(to_email, full_name, otp)
"""
import asyncio

from loguru import logger

from app.worker.celery_app import celery_app


@celery_app.task(
    bind=True,
    name="app.worker.tasks.email_tasks.send_verification_email",
    max_retries=3,
    default_retry_delay=30,
)
def send_verification_email_task(self, to_email: str, full_name: str | None, otp: str):
    """Send email verification OTP via Resend (background)."""
    try:
        from app.services.email import send_email_verification

        asyncio.run(send_email_verification(to_email, full_name, otp))
        logger.info(f"[Task: send_verification_email] ✅ Sent to {to_email}")
    except Exception as exc:
        logger.error(f"[Task: send_verification_email] ❌ Failed: {exc}")
        raise self.retry(exc=exc)
