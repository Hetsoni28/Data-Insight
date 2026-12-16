"""Redis connection pool — shared singleton across all requests.

Uses redis.asyncio with connection pooling for efficiency.
"""

import time

from loguru import logger
from redis.asyncio import ConnectionPool, Redis
from redis.exceptions import ConnectionError, TimeoutError

from app.core.config import settings

_pool: ConnectionPool | None = None

CONNECT_TIMEOUT_SECONDS = 1
RETRY_AFTER_SECONDS = 10


class FailFastPool(ConnectionPool):
    """Does not make every request wait for a Redis server that is not running.

    After a failed connection, Redis counts as unavailable for a few seconds. Code
    that can do without Redis then continues at once.
    """

    _down_until = 0.0

    async def ensure_connection(self, connection):
        if time.monotonic() < self._down_until:
            raise ConnectionError("Redis is not available.")
        try:
            await super().ensure_connection(connection)
        except (ConnectionError, TimeoutError, OSError):
            self._down_until = time.monotonic() + RETRY_AFTER_SECONDS
            raise


async def get_redis_pool() -> ConnectionPool:
    """Return the shared Redis connection pool, creating it on first call."""
    global _pool
    if _pool is None:
        _pool = FailFastPool.from_url(
            settings.REDIS_URL,
            socket_connect_timeout=CONNECT_TIMEOUT_SECONDS,
            max_connections=20,
            decode_responses=False,  # Keep as bytes for OTP storage
        )
        logger.info("[Redis] Pool created")
    return _pool


async def get_redis_client() -> Redis:
    """Return a Redis client using the shared pool."""
    pool = await get_redis_pool()
    return Redis(connection_pool=pool)


async def close_redis_pool() -> None:
    """Gracefully close the Redis pool on app shutdown."""
    global _pool
    if _pool:
        await _pool.aclose()
        _pool = None
        logger.info("[Redis] Pool closed.")
