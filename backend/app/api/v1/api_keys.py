import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RequireRole, get_current_user, get_db
from app.core.exceptions import ForbiddenException, ResourceNotFoundException, found
from app.models.api_key import ApiKey
from app.models.audit_log import AuditLog
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.api_key import (
    ApiKeyCreate,
    ApiKeyCreateResponse,
    ApiKeyResponse,
    OrganizationApiKeyResponse,
)
from app.services.api_keys import READ, WRITE, generate_api_key
from app.services.entitlements import BillingFeature, can_use_feature

router = APIRouter(prefix="/users/me/api-keys", tags=["API Keys"])

MAX_KEYS_PER_USER = 20


def _audit(request: Request, user: User, action: str, key: ApiKey) -> AuditLog:
    return AuditLog(
        tenant_id=user.tenant_id,
        user_id=user.id,
        action=action,
        resource_type="api_key",
        resource_id=str(key.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
        extra_metadata={"name": key.name, "scopes": key.scopes},
    )


def _values(key: ApiKey) -> dict:
    return {field: getattr(key, field) for field in ApiKeyResponse.model_fields}


@router.get("", response_model=list[ApiKeyResponse], summary="List my API keys")
async def list_api_keys(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(ApiKey)
        .where(ApiKey.user_id == current_user.id)
        .order_by(ApiKey.created_at.desc())
    )
    result = await db.execute(stmt)
    return result.scalars().all()


@router.get(
    "/organization",
    response_model=list[OrganizationApiKeyResponse],
    summary="List every API key of the organization (Org Admin only)",
)
async def list_organization_api_keys(
    current_user: User = Depends(RequireRole(["org_admin"])),
    db: AsyncSession = Depends(get_db),
):
    rows = await db.execute(
        select(ApiKey, User.full_name, User.email)
        .join(User, User.id == ApiKey.user_id)
        .where(ApiKey.tenant_id == current_user.tenant_id)
        .order_by(ApiKey.created_at.desc()),
    )
    return [
        OrganizationApiKeyResponse(**_values(key), owner=name or email)
        for key, name, email in rows
    ]


@router.post("", response_model=ApiKeyCreateResponse, summary="Create a new API key")
async def create_api_key(
    body: ApiKeyCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not current_user.tenant_id or current_user.is_owner:
        raise ForbiddenException("API keys are for members of an organization.")

    tenant = found(
        await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id)), "Organization",
    )
    if not can_use_feature(tenant, BillingFeature.API_ACCESS):
        raise HTTPException(
            status_code=403,
            detail="Developer API access is not included in your organization's plan.",
        )
    existing = await db.scalar(
        select(func.count(ApiKey.id)).where(ApiKey.user_id == current_user.id),
    )
    if (existing or 0) >= MAX_KEYS_PER_USER:
        raise HTTPException(
            status_code=409,
            detail=f"You already have {MAX_KEYS_PER_USER} API keys. Revoke one first.",
        )

    raw_key, hashed_key = generate_api_key()
    new_key = ApiKey(
        id=uuid.uuid4(),
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        name=body.name,
        prefix=raw_key[:12],
        hashed_key=hashed_key,
        scopes=[READ, WRITE] if body.access == WRITE else [READ],
        expires_at=(
            datetime.now(timezone.utc) + timedelta(days=body.expires_in_days)
            if body.expires_in_days
            else None
        ),
        is_active=True,
    )
    db.add(new_key)
    db.add(_audit(request, current_user, "api_key.create", new_key))
    await db.commit()

    # The key itself is shown this one time and never stored
    return ApiKeyCreateResponse(**_values(new_key), raw_key=raw_key)


@router.delete("/{key_id}", summary="Revoke an API key")
async def delete_api_key(
    key_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Members revoke their own keys, organization admins any key of the organization."""
    api_key = await db.scalar(select(ApiKey).where(ApiKey.id == key_id))
    allowed = api_key is not None and (
        api_key.user_id == current_user.id
        or (
            current_user.role == "org_admin"
            and current_user.tenant_id is not None
            and api_key.tenant_id == current_user.tenant_id
        )
    )
    if api_key is None or not allowed:
        raise ResourceNotFoundException("API Key not found.")

    db.add(_audit(request, current_user, "api_key.revoke", api_key))
    await db.delete(api_key)
    await db.commit()
    return {"message": "API Key revoked successfully."}
