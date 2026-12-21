"""Super-admin panel endpoints."""

import time
import uuid
from datetime import datetime, timedelta, timezone

import psutil
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_superuser, get_current_user, get_db
from app.core.exceptions import (
    ForbiddenException,
    ResourceNotFoundException,
    ValidationException,
)
from app.core.request_metrics import request_summary
from app.core.security import create_access_token, hash_token
from app.core.tenant_cache import clear_tenant_cache
from app.db.router import from_dedicated_databases
from app.models.ai_token_usage import AITokenUsage
from app.models.audit_log import AuditLog
from app.models.dataset import Dataset
from app.models.storage import StorageFile
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from app.repositories.audit_log import AuditLogRepository
from app.repositories.user import UserRepository
from app.services.entitlements import PLAN_CATALOG, apply_plan
from app.services.notification_service import NotificationService
from app.services.platform_stats import iso
from app.services.tenant import TenantService

APP_STARTUP_TIME = time.time()

router = APIRouter(prefix="/admin", tags=["Admin"])


async def require_superuser_or_owner(
    current_user: User = Depends(get_current_user),
) -> User:
    """Allows access to platform owners and superusers."""
    is_owner = getattr(current_user, "role", "") == "owner" or getattr(
        current_user, "is_owner", False,
    )
    if not current_user.is_superuser and not is_owner:
        raise ForbiddenException("Super-admin or owner access required.")
    return current_user


class ImpersonateRequest(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


SUPPORT_ACCESS_MINUTES = 60


@router.get("/tenants", summary="List all tenant organizations")
async def list_tenants(
    limit: int = Query(50, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_superuser_or_owner),
):

    # Subqueries for counts
    user_count_sq = (
        select(func.count(User.id))
        .where(User.tenant_id == Tenant.id, User.is_active == True)
        .scalar_subquery()
    )
    dataset_count_sq = (
        select(func.count(Dataset.id))
        .where(Dataset.tenant_id == Tenant.id, Dataset.is_deleted == False)
        .scalar_subquery()
    )
    storage_sq = (
        select(func.coalesce(func.sum(StorageFile.file_size_bytes), 0))
        .where(StorageFile.tenant_id == Tenant.id, StorageFile.deleted_at.is_(None))
        .scalar_subquery()
    )
    mfa_count_sq = (
        select(func.count(User.id))
        .where(
            User.tenant_id == Tenant.id,
            User.is_active == True,
            User.mfa_enabled == True,
        )
        .scalar_subquery()
    )
    ai_requests_sq = (
        select(func.count(AITokenUsage.id))
        .where(AITokenUsage.tenant_id == Tenant.id)
        .scalar_subquery()
    )
    last_login_sq = (
        select(func.max(UserSession.last_active_at))
        .join(User, UserSession.user_id == User.id)
        .where(User.tenant_id == Tenant.id)
        .scalar_subquery()
    )
    active_users_sq = (
        select(func.count(func.distinct(UserSession.user_id)))
        .join(User, UserSession.user_id == User.id)
        .where(User.tenant_id == Tenant.id, UserSession.is_active == True)
        .scalar_subquery()
    )

    stmt = (
        select(
            Tenant,
            user_count_sq.label("users_count"),
            dataset_count_sq.label("datasets_count"),
            storage_sq.label("storage_bytes"),
            ai_requests_sq.label("ai_requests_count"),
            last_login_sq.label("last_login"),
            active_users_sq.label("active_users_count"),
            mfa_count_sq.label("mfa_users_count"),
        )
        .where(Tenant.is_deleted == False)
        .order_by(Tenant.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await db.execute(stmt)
    rows = result.all()

    # Organizations with their own database are counted there
    def dedicated_count(session):
        return session.scalar(
            select(func.count(Dataset.id)).where(Dataset.is_deleted == False),
        )

    dedicated_datasets = await from_dedicated_databases(db, dedicated_count)

    # Total count for pagination
    total_count = (
        await db.scalar(select(func.count(Tenant.id)).where(Tenant.is_deleted == False))
        or 0
    )

    data = []
    for t in rows:
        tenant, users = t.Tenant, t.users_count or 0
        storage_bytes = int(t.storage_bytes or 0) + int(tenant.current_storage_bytes or 0)
        data.append(
            {
                "id": str(tenant.id),
                "name": tenant.name,
                "slug": tenant.slug,
                "industry": tenant.industry,
                "plan": tenant.plan,
                "billing_cycle": tenant.billing_cycle,
                "subscription_status": tenant.subscription_status,
                "mrr": round(tenant.mrr or 0, 2),
                "current_period_end": iso(tenant.current_period_end),
                "is_active": tenant.is_active,
                "suspension_reason": tenant.suspension_reason,
                "db_connection_type": tenant.db_connection_type,
                "provisioning_status": tenant.provisioning_status,
                "created_at": iso(tenant.created_at),
                "users_count": users,
                "max_users": tenant.max_users,
                "active_users": t.active_users_count or 0,
                "datasets_count": dedicated_datasets.get(tenant.id, t.datasets_count) or 0,
                "storage_bytes": storage_bytes,
                "storage_limit": tenant.max_storage_gb,
                "ai_requests": t.ai_requests_count or 0,
                "ai_tokens_this_month": tenant.current_ai_tokens_used,
                "ai_token_limit": tenant.max_ai_tokens_per_month,
                "two_step_users": t.mfa_users_count or 0,
                "last_login": iso(t.last_login),
            },
        )
    return {"data": data, "total": total_count}


class TenantStatusUpdate(BaseModel):
    is_active: bool


@router.patch("/tenants/{tenant_id}/status", summary="Toggle tenant active status")
async def update_tenant_status(
    tenant_id: uuid.UUID,
    body: TenantStatusUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superuser_or_owner),
):
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        raise ResourceNotFoundException("Tenant", str(tenant_id))

    await TenantService(db).set_active(tenant, body.is_active)
    await AuditLogRepository(db).log(
        "organization.reactivated" if body.is_active else "organization.suspended",
        tenant_id=tenant.id, user_id=admin.id, actor_user_id=admin.id,
        resource_type="tenant", resource_id=str(tenant.id),
    )
    await db.commit()

    return {"status": "success", "is_active": tenant.is_active}


class TenantDetailsUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    industry: str | None = Field(default=None, max_length=100)
    plan: str | None = None


@router.patch("/tenants/{tenant_id}", summary="Update tenant details (name, industry, plan)")
async def update_tenant_details(
    tenant_id: uuid.UUID,
    body: TenantDetailsUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superuser_or_owner),
):
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        raise ResourceNotFoundException("Tenant", str(tenant_id))

    before = {"name": tenant.name, "industry": tenant.industry, "plan": tenant.plan}
    if body.name is not None:
        if not body.name.strip():
            raise ValidationException("The name cannot be empty.")
        tenant.name = body.name.strip()
    if body.industry is not None:
        tenant.industry = body.industry.strip() or None
    if body.plan is not None:
        plan = body.plan.strip().lower()
        if plan not in PLAN_CATALOG:
            raise ValidationException(f"Unknown plan '{plan}'.")
        if plan != tenant.plan:
            apply_plan(tenant, plan)

    after = {"name": tenant.name, "industry": tenant.industry, "plan": tenant.plan}
    changed = [key for key in after if after[key] != before[key]]
    if changed:
        await AuditLogRepository(db).log(
            "organization.updated",
            tenant_id=tenant.id, user_id=admin.id, actor_user_id=admin.id,
            resource_type="tenant", resource_id=str(tenant.id),
            extra_metadata={key: {"from": before[key], "to": after[key]} for key in changed},
        )
    await db.commit()
    await clear_tenant_cache(tenant.id, tenant.slug)
    return {"status": "success", "id": str(tenant.id), **after}


@router.post(
    "/tenants/{tenant_id}/impersonate/{user_id}",
    summary="Impersonate a tenant user (audit-logged)",
)
async def impersonate_user(
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    body: ImpersonateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_superuser),
):
    """Support access: the platform owner sees the site as this user, for one hour.

    The access is its own device session, so the user sees it in their sessions
    and can end it. It cannot change the user's password, sign-in or account
    (see SUPPORT_BLOCKED_PATHS), it cannot be renewed, and it is logged and the
    user gets a notification.
    """
    target_user = await UserRepository(db).get_by_id(user_id)
    if not target_user or str(target_user.tenant_id) != str(tenant_id):
        raise ResourceNotFoundException("User", str(user_id))
    if target_user.is_superuser or target_user.is_owner or target_user.role == "owner":
        raise ForbiddenException("Platform owner accounts cannot be used for support access.")
    if not target_user.is_active:
        raise ForbiddenException("This account is deactivated.")

    reason = body.reason.strip()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=SUPPORT_ACCESS_MINUTES)
    session_id = uuid.uuid4()
    token = create_access_token(
        subject=str(target_user.id),
        role=target_user.role,
        tenant_id=str(target_user.tenant_id) if target_user.tenant_id else None,
        token_version=getattr(target_user, "token_version", 1),
        expires_delta=timedelta(minutes=SUPPORT_ACCESS_MINUTES),
        session_id=str(session_id),
        actor_id=str(admin.id),
    )
    client_ip = request.headers.get(
        "x-forwarded-for", request.client.host if request.client else "",
    ).split(",")[0].strip()
    db.add(
        UserSession(
            id=session_id,
            user_id=target_user.id,
            token_hash=hash_token(token),
            device_name="Platform support",
            os="Support access",
            browser=None,
            ip_address=client_ip[:50] or None,
            user_agent=request.headers.get("user-agent", "")[:500],
            is_active=True,
            expires_at=expires,
            last_active_at=now,
        ),
    )

    await AuditLogRepository(db).log(
        "admin.impersonate",
        tenant_id=tenant_id,
        user_id=target_user.id,
        actor_user_id=admin.id,
        resource_type="user",
        resource_id=str(user_id),
        extra_metadata={
            "reason": reason,
            "admin_email": admin.email,
            "session_id": str(session_id),
            "expires_at": expires.isoformat(),
        },
    )
    await NotificationService.create_notification(
        db,
        title="Support accessed your account",
        message=(
            f"Platform support signed in to your account for up to "
            f"{SUPPORT_ACCESS_MINUTES} minutes. Reason: {reason}. "
            "You can end this in your active sessions."
        ),
        category="Security",
        priority="High",
        notif_type="security.support_access",
        tenant_id=target_user.tenant_id,
        user_id=target_user.id,
    )
    await db.commit()

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": SUPPORT_ACCESS_MINUTES * 60,
        "expires_at": expires.isoformat(),
        "impersonating": target_user.email,
        "user_name": target_user.full_name,
        "role": target_user.role,
        "note": "This access is logged and the user has been notified.",
    }


@router.get("/users", summary="List all users globally")
async def list_users(
    search: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    tenant_id: uuid.UUID | None = None,
    limit: int = Query(50, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    where = []
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(
            or_(User.full_name.ilike(like), User.email.ilike(like), Tenant.name.ilike(like)),
        )
    if role:
        where.append(User.role == role)
    if is_active is not None:
        where.append(User.is_active == is_active)
    if tenant_id:
        where.append(User.tenant_id == tenant_id)

    last_active = (
        select(func.max(UserSession.last_active_at))
        .where(UserSession.user_id == User.id)
        .correlate(User)
        .scalar_subquery()
    )
    query = (
        select(User, Tenant.name, last_active)
        .outerjoin(Tenant, User.tenant_id == Tenant.id)
        .where(*where)
    )
    rows = (
        await db.execute(query.order_by(User.created_at.desc()).limit(limit).offset(offset))
    ).all()
    return {
        "data": [
            {
                "id": str(user.id),
                "email": user.email,
                "full_name": user.full_name,
                "role": user.role,
                "is_owner": user.is_owner or user.role == "owner",
                "tenant_id": str(user.tenant_id) if user.tenant_id else None,
                "tenant_name": tenant_name,
                "is_active": user.is_active,
                "mfa_enabled": user.mfa_enabled,
                "last_active_at": iso(seen),
                "created_at": iso(user.created_at),
            }
            for user, tenant_name, seen in rows
        ],
        "total": await db.scalar(
            select(func.count(User.id))
            .outerjoin(Tenant, User.tenant_id == Tenant.id)
            .where(*where),
        ) or 0,
    }


class UserStatusUpdate(BaseModel):
    is_active: bool


@router.patch("/users/{user_id}/status", summary="Toggle user active status")
async def update_user_status(
    user_id: uuid.UUID,
    body: UserStatusUpdate,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_superuser),
):
    user = await db.get(User, user_id)
    if not user:
        raise ResourceNotFoundException("User", str(user_id))
    # Otherwise the platform could end up without anyone who can sign in to manage it
    if not body.is_active and (user.is_owner or user.role == "owner"):
        raise ForbiddenException("Platform owner accounts cannot be deactivated here.")

    user.is_active = body.is_active
    await AuditLogRepository(db).log(
        "account.activated" if body.is_active else "account.deactivated",
        tenant_id=user.tenant_id, user_id=user.id, actor_user_id=admin.id,
        resource_type="user", resource_id=str(user.id),
    )
    await db.commit()
    return {"status": "success", "is_active": user.is_active}


@router.get("/tenants/{tenant_id}/activity", summary="Tenant activity timeline")
async def get_tenant_activity(
    tenant_id: uuid.UUID,
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    rows = (
        await db.execute(
            select(AuditLog, User.full_name, User.email)
            .outerjoin(User, User.id == func.coalesce(AuditLog.actor_user_id, AuditLog.user_id))
            .where(AuditLog.tenant_id == tenant_id)
            .order_by(AuditLog.created_at.desc())
            .limit(limit),
        )
    ).all()
    return {
        "data": [
            {
                "id": str(log.id),
                "action": log.action,
                "user": full_name or email,
                "status": (log.status or "success").lower(),
                "created_at": iso(log.created_at),
            }
            for log, full_name, email in rows
        ],
    }


@router.get("/monitoring", summary="System Monitoring Metrics")
async def get_monitoring(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    uptime_seconds = int(time.time() - APP_STARTUP_TIME)

    # Read real hardware metrics
    cpu_percent = psutil.cpu_percent(interval=0.1)
    memory_percent = psutil.virtual_memory().percent
    requests = request_summary()

    # Count real active database connections
    # We use a raw query to check pg_stat_activity if using postgres
    try:
        async with db.begin_nested():  # a failed query must not end the whole transaction
            active_connections = await db.scalar(
                text("SELECT count(*) FROM pg_stat_activity WHERE state = 'active'"),
            )
    except Exception:
        active_connections = None  # only Postgres can tell

    alerts = []
    for metric, value, limit in (
        ("CPU usage", cpu_percent, 90),
        ("Memory usage", memory_percent, 90),
        ("Server error rate", requests["error_rate"], 5),
    ):
        if value >= limit:
            alerts.append(
                {
                    "id": metric.lower().replace(" ", "-"),
                    "level": "warning",
                    "message": f"{metric} is high: {value}%",
                },
            )

    return {
        "uptime_seconds": uptime_seconds,
        "active_connections": active_connections,
        "error_rate": requests["error_rate"],
        "cpu_percent": cpu_percent,
        "memory_percent": memory_percent,
        "api_latency_ms": requests["avg_response_ms"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "alerts": alerts,
    }
