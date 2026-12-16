"""Programmatic access with API keys.

A key acts as the member who created it, inside the organization it was created
for. It only opens the data endpoints below, never accounts, the team, settings,
billing or other keys.
"""

import hashlib
import re
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from loguru import logger
from redis.asyncio import Redis
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.redis import get_redis_pool
from app.models.api_gateway import ApiRequestLog
from app.models.api_key import ApiKey
from app.models.tenant import Tenant
from app.models.user import User
from app.services.entitlements import BillingFeature, can_use_feature

KEY_PREFIX = "sk_live_"
READ, WRITE = "read", "write"

_OPEN_PATHS = re.compile(
    r"^/api/v1/(datasets|tenant-datasets|reports|tenant-reports|tenant-dashboards"
    r"|tenant-charts|tenant-analytics|workspaces|ai)(/|$)",
)


def is_data_path(path: str) -> bool:
    """Does this address work with datasets, reports and other content?"""
    return bool(_OPEN_PATHS.match(path))


# POST requests that only read data
_READ_POSTS = re.compile(r"/(query|query/structured)/?$")


class ApiKeyError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


@dataclass(frozen=True)
class ApiKeyIdentity:
    key_id: uuid.UUID
    user_id: uuid.UUID
    tenant_id: uuid.UUID
    role: str
    can_write: bool


def generate_api_key() -> tuple[str, str]:
    """A new key, and the hash that is stored instead of it."""
    raw_key = KEY_PREFIX + secrets.token_urlsafe(32)
    return raw_key, hash_api_key(raw_key)


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode()).hexdigest()


def key_from_headers(headers) -> str | None:
    """The API key of a request: `Authorization: Bearer sk_live_…` or `X-API-Key`."""
    authorization = headers.get("authorization") or ""
    if authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
        return token if token.startswith(KEY_PREFIX) else None
    return headers.get("x-api-key")


def can_write(scopes: list[str] | None) -> bool:
    return bool({WRITE, "*"} & set(scopes or ()))


async def authenticate(
    db: AsyncSession, raw_key: str, method: str, path: str,
) -> ApiKeyIdentity:
    """Check the key and whether it may make this request."""
    row = (
        await db.execute(
            select(ApiKey, User, Tenant)
            .join(User, User.id == ApiKey.user_id)
            .join(Tenant, Tenant.id == ApiKey.tenant_id)
            .where(ApiKey.hashed_key == hash_api_key(raw_key)),
        )
    ).first()
    if not row:
        raise ApiKeyError(401, "This API key is not valid.")
    key, user, tenant = row
    expires_at = key.expires_at
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if not key.is_active or (expires_at and expires_at <= datetime.now(timezone.utc)):
        raise ApiKeyError(401, "This API key has expired or was revoked.")
    if (
        not user.is_active
        or user.is_owner
        or user.tenant_id != key.tenant_id
        or tenant.is_deleted
    ):
        raise ApiKeyError(401, "The member who created this API key has no access anymore.")
    if not can_use_feature(tenant, BillingFeature.API_ACCESS):
        raise ApiKeyError(403, "API access is not included in your organization's plan.")
    if not _OPEN_PATHS.match(path):
        raise ApiKeyError(403, "API keys cannot be used for this endpoint.")

    writes = can_write(key.scopes)
    reads_only = method in ("GET", "HEAD") or (
        method == "POST" and _READ_POSTS.search(path)
    )
    if not writes and not reads_only:
        raise ApiKeyError(403, "This API key is read-only.")
    return ApiKeyIdentity(key.id, user.id, key.tenant_id, user.role, writes)


# Used when Redis is down: (minute, requests) per key in this process
_local_counts: dict[uuid.UUID, tuple[int, int]] = {}


async def check_rate_limit(key_id: uuid.UUID) -> None:
    minute = int(time.time() // 60)
    try:
        redis = Redis(connection_pool=await get_redis_pool())
        name = f"api_key_requests:{key_id}:{minute}"
        count = await redis.incr(name)
        if count == 1:
            await redis.expire(name, 120)
    except Exception:
        last_minute, count = _local_counts.get(key_id, (minute, 0))
        count = count + 1 if last_minute == minute else 1
        _local_counts[key_id] = (minute, count)
    if count > settings.API_KEY_REQUESTS_PER_MINUTE:
        raise ApiKeyError(
            429,
            f"Limit of {settings.API_KEY_REQUESTS_PER_MINUTE} requests per minute reached.",
        )


async def record_request(
    db: AsyncSession, key_id: uuid.UUID, request, status_code: int, latency_ms: float,
) -> None:
    """Log the request and count it. A failure here never breaks the request."""
    try:
        size = request.headers.get("content-length", "0")
        db.add(
            ApiRequestLog(
                api_key_id=key_id,
                endpoint=request.url.path[:255],
                method=request.method[:10],
                status_code=status_code,
                latency_ms=int(latency_ms),
                payload_size_bytes=int(size) if size.isdigit() and len(size) < 10 else 0,
                ip_address=request.client.host[:45] if request.client else None,
                user_agent=(request.headers.get("user-agent") or "")[:255] or None,
            ),
        )
        await db.execute(
            update(ApiKey)
            .where(ApiKey.id == key_id)
            .values(
                usage_count=ApiKey.usage_count + 1,
                last_used_at=datetime.now(timezone.utc),
            ),
        )
        await db.commit()
    except Exception as exc:
        logger.warning(f"[API keys] Could not record a request: {exc}")
