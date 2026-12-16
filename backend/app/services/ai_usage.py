"""Records what an AI call really used: one place for cost reports and quotas."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai_token_usage import AITokenUsage
from app.services.ai.base import LLMResponse
from app.services.quota_service import QuotaService


async def record_ai_usage(
    session: AsyncSession,
    response: LLMResponse,
    *,
    tenant_id: uuid.UUID,
    feature: str,
    user_id: uuid.UUID | None = None,
    report_id: uuid.UUID | None = None,
    dataset_id: uuid.UUID | None = None,
) -> None:
    """Save the token usage of a finished AI call and take it off the monthly quota."""
    session.add(
        AITokenUsage(
            tenant_id=tenant_id,
            user_id=user_id,
            feature=feature,
            model=f"{response.provider}:{response.model}",
            prompt_tokens=response.prompt_tokens,
            completion_tokens=response.completion_tokens,
            total_tokens=response.total_tokens,
            cost_usd=response.cost_usd,
            latency_ms=response.latency_ms,
            status_code=200,
            report_id=report_id,
            dataset_id=dataset_id,
        ),
    )
    await session.flush()
    await QuotaService(session).consume_ai_tokens(tenant_id, response.total_tokens)
