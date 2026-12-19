"""Rate limiter setup using SlowAPI."""

from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import settings

# Singleton limiter — apply to AI endpoints, utilizing Redis backend
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["200/minute"],
    storage_uri=settings.REDIS_URL,
    # slowapi types these as strings, but redis needs a number for the timeout
    storage_options={"socket_connect_timeout": 1},  # pyright: ignore[reportArgumentType]
    in_memory_fallback_enabled=True,  # keeps limiting when Redis is not available
)
