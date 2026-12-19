import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, desc, func, select
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.core.security import hash_token
from app.models.api_gateway import (
    ApiIntegration,
    ApiRequestLog,
    OAuthClient,
)
from app.models.api_key import ApiKey
from app.models.security import ThreatIntelligence
from app.models.user import User, UserRole
from app.models.workspace import Workspace

router = APIRouter(tags=["owner-api-gateway"])


def require_owner(current_user: User = Depends(get_current_user)):
    # UserRole is a plain class with string constants, owner = "owner"
    # Also accept is_owner flag as fallback for platform owners
    if current_user.role != UserRole.owner and not current_user.is_owner:
        raise HTTPException(status_code=403, detail="Not authorized")
    return current_user


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get live KPIs for the API Gateway."""
    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    # Total requests in last 30 days
    total_req_result = await db.execute(
        select(func.count(ApiRequestLog.id)).where(
            ApiRequestLog.created_at >= thirty_days_ago,
        ),
    )
    total_requests = total_req_result.scalar_one_or_none() or 0

    # Today's requests
    today_req_result = await db.execute(
        select(func.count(ApiRequestLog.id)).where(ApiRequestLog.created_at >= today),
    )
    today_requests = today_req_result.scalar_one_or_none() or 0

    # Errors in last 30 days
    error_req_result = await db.execute(
        select(func.count(ApiRequestLog.id)).where(
            and_(
                ApiRequestLog.created_at >= thirty_days_ago,
                ApiRequestLog.status_code >= 400,
            ),
        ),
    )
    error_requests = error_req_result.scalar_one_or_none() or 0

    # Average Latency
    avg_latency_result = await db.execute(
        select(func.avg(ApiRequestLog.latency_ms)).where(
            ApiRequestLog.created_at >= thirty_days_ago,
        ),
    )
    avg_latency = float(avg_latency_result.scalar_one_or_none() or 0.0)

    # Active Keys
    active_keys_result = await db.execute(
        select(func.count(ApiKey.id)).where(ApiKey.is_active == True),
    )
    active_keys = active_keys_result.scalar_one_or_none() or 0

    # Developer Apps
    apps_result = await db.execute(select(func.count(OAuthClient.id)))
    developer_apps = apps_result.scalar_one_or_none() or 0

    return {
        "total_requests": total_requests,
        "today_requests": today_requests,
        "successful_requests": total_requests - error_requests,
        "failed_requests": error_requests,
        "error_rate": (
            (error_requests / total_requests * 100) if total_requests > 0 else 0
        ),
        "avg_latency_ms": round(avg_latency, 2),
        "active_api_keys": active_keys,
        "developer_apps": developer_apps,
        "api_availability": (
            None
            if total_requests == 0
            else round(100 - ((error_requests / total_requests) * 100), 2)
        ),
    }


@router.get("/usage-trends")
async def get_usage_trends(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get usage trends for the charts (last 30 days aggregated by day)."""
    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)

    # In postgres, we can use date_trunc. For sqlite compat in dev, we cast to date
    from sqlalchemy import Date, cast

    result = await db.execute(
        select(
            cast(ApiRequestLog.created_at, Date).label("date"),
            func.count(ApiRequestLog.id).label("requests"),
        )
        .where(ApiRequestLog.created_at >= thirty_days_ago)
        .group_by("date")
        .order_by("date"),
    )

    trends = []
    for row in result:
        # Convert date object to string "YYYY-MM-DD"
        date_str = row.date.strftime("%Y-%m-%d")
        trends.append({"date": date_str, "requests": row.requests})

    return {"trends": trends}


@router.get("/errors")
async def get_error_analytics(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get error counts grouped by status code."""
    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)

    result = await db.execute(
        select(ApiRequestLog.status_code, func.count(ApiRequestLog.id))
        .where(
            and_(
                ApiRequestLog.created_at >= thirty_days_ago,
                ApiRequestLog.status_code >= 400,
            ),
        )
        .group_by(ApiRequestLog.status_code),
    )

    errors = {}
    for code, count in result:
        errors[str(code)] = count

    return {"errors": errors}


@router.get("/live-requests")
async def get_live_requests(
    limit: int = Query(20, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Get the most recent API requests."""
    result = await db.execute(
        select(ApiRequestLog).order_by(desc(ApiRequestLog.created_at)).limit(limit),
    )
    logs = result.scalars().all()

    return {
        "requests": [
            {
                "id": str(log.id),
                "endpoint": log.endpoint,
                "method": log.method,
                "status_code": log.status_code,
                "latency_ms": log.latency_ms,
                "ip_address": log.ip_address,
                "country": log.country,
                "timestamp": log.created_at.isoformat(),
            }
            for log in logs
        ],
    }


@router.get("/keys")
async def get_api_keys(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get all API keys across the platform."""
    result = await db.execute(select(ApiKey).order_by(desc(ApiKey.created_at)))
    keys = result.scalars().all()

    return {
        "keys": [
            {
                "id": str(key.id),
                "name": key.name,
                "prefix": key.prefix,
                "is_active": key.is_active,
                "created_at": key.created_at.isoformat(),
                "last_used_at": (
                    key.last_used_at.isoformat() if key.last_used_at else None
                ),
                "usage_count": key.usage_count,
            }
            for key in keys
        ],
    }


@router.get("/oauth-clients")
async def get_oauth_clients(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get all OAuth clients (Developer Apps)."""
    result = await db.execute(
        select(OAuthClient).order_by(desc(OAuthClient.created_at)),
    )
    clients = result.scalars().all()

    return {"clients": [_client_out(client) for client in clients]}


OAUTH_SCOPES = {"read:all", "write:all", "read:datasets", "write:datasets", "read:reports", "write:reports"}


class OAuthClientCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    redirect_uri: str = Field(min_length=1, max_length=2000)
    scopes: list[str] = Field(default_factory=list)


class OAuthClientUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    active: bool | None = None


def _client_out(client: OAuthClient) -> dict:
    return {
        "id": str(client.id),
        "client_id": client.client_id,
        "name": client.client_name,
        "is_active": client.is_active,
        "usage_count": client.usage_count,
        "created_at": client.created_at.isoformat(),
        "scopes": client.scopes,
        "redirect_uris": client.redirect_uris,
    }


async def _get_client(db: AsyncSession, client_uuid: uuid.UUID) -> OAuthClient:
    client = await db.get(OAuthClient, client_uuid)
    if not client:
        raise HTTPException(status_code=404, detail="Application not found")
    return client


@router.post("/oauth-clients", status_code=201)
async def create_oauth_client(
    body: OAuthClientCreate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Register a developer application. The secret is returned once and only stored hashed."""
    uri = body.redirect_uri.strip()
    parsed = urlparse(uri)
    local = parsed.hostname in ("localhost", "127.0.0.1")
    if parsed.scheme not in ("https", "http") or not parsed.netloc or (parsed.scheme == "http" and not local):
        raise HTTPException(status_code=422, detail="Redirect URI must be an https:// address (http only for localhost)")
    scopes = sorted(set(body.scopes))
    unknown = [s for s in scopes if s not in OAUTH_SCOPES]
    if unknown or not scopes:
        raise HTTPException(status_code=422, detail=f"Choose at least one valid scope (unknown: {', '.join(unknown) or 'none'})")

    workspace_id = (
        await db.execute(
            select(Workspace.id).where(Workspace.tenant_id == current_user.tenant_id).order_by(Workspace.created_at).limit(1),
        )
    ).scalar_one_or_none() if current_user.tenant_id else None
    if not workspace_id:
        raise HTTPException(status_code=400, detail="Your account needs a workspace before apps can be registered")

    secret = "cs_" + secrets.token_urlsafe(32)
    client = OAuthClient(
        workspace_id=workspace_id,
        client_name=body.name.strip(),
        client_id="ci_" + secrets.token_hex(16),
        client_secret_hash=hash_token(secret),
        redirect_uris=[uri],
        scopes=scopes,
        is_active=True,
    )
    db.add(client)
    await db.commit()
    await db.refresh(client)
    return {**_client_out(client), "client_secret": secret}


@router.put("/oauth-clients/{client_uuid}")
async def update_oauth_client(
    client_uuid: uuid.UUID,
    body: OAuthClientUpdate,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Rename an application or turn it on/off."""
    client = await _get_client(db, client_uuid)
    if body.name is not None:
        client.client_name = body.name.strip()
    if body.active is not None:
        client.is_active = body.active
    await db.commit()
    await db.refresh(client)
    return _client_out(client)


@router.post("/oauth-clients/{client_uuid}/rotate-secret")
async def rotate_oauth_client_secret(
    client_uuid: uuid.UUID,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Issue a new secret; the old one stops working. Returned once."""
    client = await _get_client(db, client_uuid)
    secret = "cs_" + secrets.token_urlsafe(32)
    client.client_secret_hash = hash_token(secret)
    await db.commit()
    return {**_client_out(client), "client_secret": secret}


@router.delete("/oauth-clients/{client_uuid}", status_code=204)
async def delete_oauth_client(
    client_uuid: uuid.UUID,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> None:
    """Revoke an application permanently."""
    client = await _get_client(db, client_uuid)
    await db.delete(client)
    await db.commit()


@router.get("/integrations")
async def get_integrations(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get status of all external API Integrations."""
    result = await db.execute(select(ApiIntegration))
    integrations = result.scalars().all()

    return {
        "integrations": [
            {
                "id": str(integ.id),
                "provider": integ.provider,
                "is_active": integ.is_active,
                "health_status": integ.health_status,
                "last_sync_at": (
                    integ.last_sync_at.isoformat() if integ.last_sync_at else None
                ),
            }
            for integ in integrations
        ],
    }


@router.get("/security")
async def get_security_overview(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
) -> Any:
    """Get security events, threat detection, rate limit violations."""
    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)

    # Example: Rate limit violations (429)
    rate_limit_result = await db.execute(
        select(func.count(ApiRequestLog.id)).where(
            and_(
                ApiRequestLog.created_at >= thirty_days_ago,
                ApiRequestLog.status_code == 429,
            ),
        ),
    )
    rate_limit_violations = rate_limit_result.scalar_one_or_none() or 0

    # Example: Unauthorized (401/403)
    auth_failure_result = await db.execute(
        select(func.count(ApiRequestLog.id)).where(
            and_(
                ApiRequestLog.created_at >= thirty_days_ago,
                ApiRequestLog.status_code.in_([401, 403]),
            ),
        ),
    )
    auth_failures = auth_failure_result.scalar_one_or_none() or 0

    # Query actual blocked IPs from ThreatIntelligence
    blocked_ips_result = await db.execute(
        select(func.count(ThreatIntelligence.id)).where(
            ThreatIntelligence.is_blocked == True,
        ),
    )
    blocked_ips_count = blocked_ips_result.scalar_one_or_none() or 0

    # Calculate dynamic threat level
    threat_level = "Low"
    if blocked_ips_count > 100 or auth_failures > 500:
        threat_level = "High"
    elif blocked_ips_count > 20 or auth_failures > 100:
        threat_level = "Medium"

    return {
        "rate_limit_violations": rate_limit_violations,
        "authentication_failures": auth_failures,
        "blocked_ips_count": blocked_ips_count,
        "threat_level": threat_level,
    }
