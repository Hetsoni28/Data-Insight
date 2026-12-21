import asyncio
import time
from collections.abc import Awaitable
from typing import cast

from fastapi import APIRouter, Depends
from loguru import logger
from sqlalchemy import text

from app.api.deps import require_owner
from app.core.config import settings
from app.core.request_metrics import request_summary
from app.core.websockets import manager as ws_manager
from app.db.redis import get_redis_client
from app.db.session import engine
from app.models.user import User
from app.services.ai.router import LLMRouter

router = APIRouter()

OK, DOWN, NOT_SET = "operational", "down", "not_configured"


def _milliseconds(since: float) -> str:
    return f"{(time.perf_counter() - since) * 1000:.0f} ms"


async def _check_database() -> tuple[str, str]:
    start = time.perf_counter()
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:
        logger.warning(f"[Health] Database: {type(exc).__name__}")
        return DOWN, "No answer"
    return OK, f"Answers in {_milliseconds(start)}"


async def _check_redis() -> tuple[str, str, int | None]:
    start = time.perf_counter()
    try:
        redis = await get_redis_client()
        await redis.ping()
        answer = f"Answers in {_milliseconds(start)}"
        # redis-py types llen as int | Awaitable[int]; the asyncio client returns the awaitable
        waiting = await cast(Awaitable[int], redis.llen("celery"))
    except Exception as exc:
        logger.warning(f"[Health] Redis: {type(exc).__name__}")
        return DOWN, "No answer", None
    return OK, answer, int(waiting)


async def _check_workers(waiting: int | None) -> tuple[str, str]:
    """Asks the background workers themselves; an empty queue alone proves nothing."""
    if waiting is None:
        return DOWN, "Needs Redis"
    from app.worker.celery_app import celery_app

    try:
        answers = await asyncio.wait_for(
            asyncio.to_thread(celery_app.control.ping, timeout=1.0), timeout=4,
        )
    except Exception as exc:
        logger.warning(f"[Health] Workers: {type(exc).__name__}")
        answers = []
    jobs = f"{waiting} {'job' if waiting == 1 else 'jobs'} waiting"
    return (OK, jobs) if answers else (DOWN, f"No worker answers, {jobs}")


@router.get("", summary="Get Platform Health")
async def get_platform_health(_: User = Depends(require_owner)):
    """Every part the product needs, checked at this moment."""
    database, (redis_status, redis_detail, waiting) = await asyncio.gather(
        _check_database(), _check_redis(),
    )
    workers = await _check_workers(waiting)

    llm = LLMRouter()
    ai = [
        name
        for name, provider in (("Groq", llm.groq_provider), ("Gemini", llm.gemini_provider))
        if provider.is_available()
    ]
    if settings.SMTP_USER and settings.SMTP_PASSWORD:
        email = (OK, "SMTP is set up")
    elif settings.RESEND_API_KEY:
        email = (OK, "Resend is set up, for report emails only")
    else:
        email = (NOT_SET, "No emails are sent")
    average = request_summary()["avg_response_ms"]
    live = sum(len(c) for c in ws_manager.active_connections.values())

    parts = [
        (
            "api", "API", OK,
            f"Average answer {average:.0f} ms" if average is not None else "No requests yet",
        ),
        ("db", "Database", *database),
        ("redis", "Redis", redis_status, redis_detail),
        ("jobs", "Background worker", *workers),
        (
            "ai", "AI providers", OK if ai else NOT_SET,
            f"{' and '.join(ai)} set up" if ai else "No API key is set",
        ),
        ("email", "Email", *email),
        ("ws", "Live updates", OK, f"{live} {'browser' if live == 1 else 'browsers'} connected"),
    ]
    return {
        "data": [
            {"id": key, "name": name, "status": status, "detail": detail}
            for key, name, status, detail in parts
        ],
    }
