import secrets
import uuid
from datetime import timedelta
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import case, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.core.security import hash_token
from app.models.api_gateway import ApiRequestLog, OAuthClient
from app.models.api_key import ApiKey
from app.models.tenant import Tenant
from app.models.user import User
from app.models.workspace import Workspace
from app.services.platform_stats import iso, per_day, percent_change, utc_now

router = APIRouter(tags=["owner-api-gateway"])

FAILED = case((ApiRequestLog.status_code >= 400, 1), else_=0)


@router.get("/overview")
async def get_overview(
    days: int = Query(30, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Requests made with API keys: how many, how fast, and which ones failed."""
    now = utc_now()
    since = now - timedelta(days=days)
    in_period = ApiRequestLog.created_at >= since

    total, failed, latency = (
        await db.execute(
            select(
                func.count(ApiRequestLog.id), func.sum(FAILED), func.avg(ApiRequestLog.latency_ms),
            ).where(in_period),
        )
    ).one()
    before = (
        await db.scalar(
            select(func.count(ApiRequestLog.id)).where(
                ApiRequestLog.created_at >= since - timedelta(days=days),
                ApiRequestLog.created_at < since,
            ),
        )
        or 0
    )
    codes = (
        await db.execute(
            select(ApiRequestLog.status_code, func.count(ApiRequestLog.id))
            .where(in_period, ApiRequestLog.status_code >= 400)
            .group_by(ApiRequestLog.status_code)
            .order_by(desc(func.count(ApiRequestLog.id))),
        )
    ).all()
    endpoints = (
        await db.execute(
            select(
                ApiRequestLog.method,
                ApiRequestLog.endpoint,
                func.count(ApiRequestLog.id).label("requests"),
                func.sum(FAILED).label("failed"),
                func.avg(ApiRequestLog.latency_ms).label("latency"),
            )
            .where(in_period)
            .group_by(ApiRequestLog.method, ApiRequestLog.endpoint)
            .order_by(desc("requests"))
            .limit(10),
        )
    ).all()
    return {
        "days": days,
        "requests": total,
        "change": percent_change(total, before),
        "failed": int(failed or 0),
        "failed_share": round(int(failed or 0) / total * 100, 1) if total else None,
        "avg_latency_ms": round(latency) if latency is not None else None,
        "active_keys": await db.scalar(
            select(func.count(ApiKey.id)).where(ApiKey.is_active == True),
        ) or 0,
        "daily": await per_day(
            db, ApiRequestLog.created_at, days,
            {"requests": func.count(ApiRequestLog.id), "failed": func.sum(FAILED)},
        ),
        "status_codes": [{"code": code, "requests": count} for code, count in codes],
        "endpoints": [
            {
                "method": row.method,
                "endpoint": row.endpoint,
                "requests": row.requests,
                "failed": int(row.failed or 0),
                "avg_latency_ms": round(row.latency or 0),
            }
            for row in endpoints
        ],
    }


@router.get("/requests")
async def get_requests(
    failed_only: bool = False,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """The latest API requests, with the key and organization that made them."""
    where = [ApiRequestLog.status_code >= 400] if failed_only else []
    rows = (
        await db.execute(
            select(ApiRequestLog, ApiKey.name, Tenant.name)
            .outerjoin(ApiKey, ApiRequestLog.api_key_id == ApiKey.id)
            .outerjoin(Tenant, ApiKey.tenant_id == Tenant.id)
            .where(*where)
            .order_by(desc(ApiRequestLog.created_at))
            .limit(limit)
            .offset(offset),
        )
    ).all()
    return {
        "total": await db.scalar(select(func.count(ApiRequestLog.id)).where(*where)) or 0,
        "data": [
            {
                "id": str(log.id),
                "method": log.method,
                "endpoint": log.endpoint,
                "status_code": log.status_code,
                "latency_ms": log.latency_ms,
                "ip_address": log.ip_address,
                "key_name": key_name,
                "organization": organization,
                "created_at": iso(log.created_at),
            }
            for log, key_name, organization in rows
        ],
    }


@router.get("/keys")
async def get_api_keys(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """All API keys. The key itself is never stored, only its first characters."""
    rows = (
        await db.execute(
            select(
                ApiKey, Tenant.name, User.full_name, User.email,
                case((ApiKey.expires_at < utc_now(), 1), else_=0),
            )
            .outerjoin(Tenant, ApiKey.tenant_id == Tenant.id)
            .outerjoin(User, ApiKey.user_id == User.id)
            .order_by(desc(ApiKey.created_at)),
        )
    ).all()
    return {
        "data": [
            {
                "id": str(key.id),
                "name": key.name,
                "prefix": key.prefix,
                "organization": organization,
                "created_by": full_name or email,
                "status": "revoked" if not key.is_active else "expired" if expired else "active",
                "usage_count": key.usage_count,
                "created_at": iso(key.created_at),
                "last_used_at": iso(key.last_used_at),
            }
            for key, organization, full_name, email, expired in rows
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
