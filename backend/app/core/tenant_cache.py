"""Short-lived Redis cache of tenant metadata used by TenantMiddleware."""

import uuid

from loguru import logger
from redis.asyncio import Redis

from app.db.redis import get_redis_pool


def tenant_cache_key(
    tenant_id: uuid.UUID | str | None = None, slug: str | None = None,
) -> str:
    return f"tenant:meta:id:{tenant_id}" if tenant_id else f"tenant:meta:slug:{slug}"


async def clear_tenant_cache(tenant_id: uuid.UUID | str, slug: str | None) -> None:
    """Drop cached metadata so a change (e.g. suspension) applies immediately.

    Best effort: without Redis nothing is cached, and entries expire in 60s anyway.
    """
    try:
        redis = Redis(connection_pool=await get_redis_pool())
        await redis.delete(tenant_cache_key(tenant_id), tenant_cache_key(slug=slug))
    except Exception as exc:
        logger.debug(f"[Tenant cache] Not cleared: {exc}")
