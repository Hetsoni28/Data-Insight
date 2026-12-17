"""Super-admin panel endpoints."""

import time
import uuid
from datetime import datetime, timedelta, timezone

import psutil
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

APP_STARTUP_TIME = time.time()

from app.api.deps import get_current_superuser, get_current_user, get_db
from app.core.request_metrics import request_summary
from app.db.router import from_dedicated_databases, sum_everywhere, tenant_route
from app.models.ai_token_usage import AITokenUsage
from app.models.tenant import Tenant
from app.models.user import User
from app.repositories.audit_log import AuditLogRepository
from app.repositories.tenant import TenantRepository
from app.services.tenant import TenantService

router = APIRouter(prefix="/admin", tags=["Admin"])


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _last_months(now: datetime, count: int) -> list[tuple[datetime, datetime]]:
    """Start and end of the last `count` calendar months, oldest first."""
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = (start + timedelta(days=32)).replace(day=1)
    result = []
    for _ in range(count):
        result.append((start, end))
        end, start = start, (start - timedelta(days=1)).replace(day=1)
    return result[::-1]


async def require_superuser_or_owner(
    current_user: User = Depends(get_current_user),
) -> User:
    """Allows access to platform owners and superusers."""
    is_owner = getattr(current_user, "role", "") == "owner" or getattr(
        current_user, "is_owner", False,
    )
    if not current_user.is_superuser and not is_owner:
        from app.core.exceptions import ForbiddenException

        raise ForbiddenException("Super-admin or owner access required.")
    return current_user


class ImpersonateRequest(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


SUPPORT_ACCESS_MINUTES = 60


@router.get("/tenants", summary="List all tenant organizations")
async def list_tenants(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_superuser_or_owner),
):

    from app.models.ai_token_usage import AITokenUsage
    from app.models.dataset import Dataset
    from app.models.storage import StorageFile
    from app.models.user_session import UserSession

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

    def calculate_health(users: int, datasets: int, active: bool):
        if not active:
            return "Critical"
        if users > 10 and datasets > 5:
            return "Excellent"
        if users > 3 and datasets > 1:
            return "Good"
        return "Needs Attention"

    data = [
        {
            "id": str(t.Tenant.id),
            "name": t.Tenant.name,
            "slug": t.Tenant.slug,
            "plan": (t.Tenant.plan or "starter").title(),
            "industry": t.Tenant.industry or "Technology",
            "is_active": t.Tenant.is_active,
            "created_at": (
                t.Tenant.created_at.isoformat() if t.Tenant.created_at else None
            ),
            "users_count": t.users_count or 0,
            "active_users": t.active_users_count or 0,
            "datasets_count": dedicated_datasets.get(t.Tenant.id, t.datasets_count) or 0,
            "storage_used": round(
                ((t.storage_bytes or 0) + (t.Tenant.current_storage_bytes or 0))
                / 1073741824,
                2,
            ),  # bytes to GB
            "storage_limit": t.Tenant.max_storage_gb,
            "ai_requests": t.ai_requests_count or 0,
            # Share of active users who protect their account with 2-step login
            "security_score": round(
                (t.mfa_users_count or 0) / max(t.users_count or 0, 1) * 100,
            ),
            "health_score": calculate_health(
                t.users_count or 0,
                dedicated_datasets.get(t.Tenant.id, t.datasets_count) or 0,
                t.Tenant.is_active,
            ),
            "mrr": t.Tenant.mrr or 0.0,
            "current_period_end": (
                t.Tenant.current_period_end.isoformat()
                if t.Tenant.current_period_end
                else None
            ),
            "last_login": t.last_login.isoformat() if t.last_login else None,
        }
        for t in rows
    ]
    return {"data": data, "total": total_count}


class TenantStatusUpdate(BaseModel):
    is_active: bool


@router.patch("/tenants/{tenant_id}/status", summary="Toggle tenant active status")
async def update_tenant_status(
    tenant_id: uuid.UUID,
    body: TenantStatusUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_superuser_or_owner),
):
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        from app.core.exceptions import ResourceNotFoundException

        raise ResourceNotFoundException("Tenant", str(tenant_id))

    await TenantService(db).set_active(tenant, body.is_active)

    return {"status": "success", "is_active": tenant.is_active}


class TenantDetailsUpdate(BaseModel):
    name: str | None = None
    industry: str | None = None
    plan: str | None = None


@router.patch("/tenants/{tenant_id}", summary="Update tenant details (name, industry, plan)")
async def update_tenant_details(
    tenant_id: uuid.UUID,
    body: TenantDetailsUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_superuser_or_owner),
):
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        from app.core.exceptions import ResourceNotFoundException
        raise ResourceNotFoundException("Tenant", str(tenant_id))

    if body.name is not None:
        tenant.name = body.name.strip()
    if body.industry is not None:
        tenant.industry = body.industry.strip()
    if body.plan is not None:
        from app.core.exceptions import ValidationException
        from app.services.entitlements import PLAN_CATALOG, apply_plan

        plan = body.plan.strip().lower()
        if plan not in PLAN_CATALOG:
            raise ValidationException(f"Unknown plan '{plan}'.")
        apply_plan(tenant, plan)

    await db.commit()
    await db.refresh(tenant)
    return {"status": "success", "id": str(tenant.id), "name": tenant.name, "industry": tenant.industry, "plan": tenant.plan}


@router.get("/kpis", summary="Global platform KPIs (V2 Dashboard)")
async def global_kpis(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from datetime import datetime, timezone

    from app.models.dataset import Dataset
    from app.models.report import Report
    from app.models.user_session import UserSession

    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    # 1. Organization Stats
    total_orgs = (
        await db.execute(
            select(func.count(Tenant.id)).where(Tenant.is_deleted == False),
        )
    ).scalar_one()
    active_orgs = (
        await db.execute(
            select(func.count(Tenant.id)).where(
                Tenant.is_deleted == False, Tenant.is_active == True,
            ),
        )
    ).scalar_one()
    trial_orgs = (
        await db.execute(
            select(func.count(Tenant.id)).where(
                Tenant.is_deleted == False, Tenant.subscription_status == "trialing",
            ),
        )
    ).scalar_one()

    # 2. User Stats
    total_users = (
        await db.execute(select(func.count(User.id)).where(User.is_active == True))
    ).scalar_one()

    # Logins today (count distinct users in user_sessions created today)
    logins_today_stmt = select(func.count(func.distinct(UserSession.user_id))).where(
        UserSession.created_at >= today_start,
    )
    logins_today = (await db.execute(logins_today_stmt)).scalar_one()

    # Active sessions (expires_at > now)
    active_sessions = (
        await db.execute(
            select(func.count(UserSession.id)).where(
                UserSession.expires_at > now, UserSession.is_active == True,
            ),
        )
    ).scalar_one()

    # 3. Data & Usage Stats
    total_datasets = await sum_everywhere(
        db, select(func.count(Dataset.id)).where(Dataset.is_deleted == False),
    )
    total_reports = await sum_everywhere(
        db, select(func.count(Report.id)).where(Report.is_deleted == False),
    )

    # Storage: the platform's own files plus every organization's datasets
    from app.models.storage import StorageFile

    storage_result = await db.scalar(
        select(func.coalesce(func.sum(StorageFile.file_size_bytes), 0)).where(
            StorageFile.deleted_at.is_(None),
        ),
    )
    dataset_bytes = await sum_everywhere(
        db,
        select(func.coalesce(func.sum(Dataset.file_size_bytes), 0)).where(
            Dataset.is_deleted == False,
        ),
    )
    storage_bytes = int(storage_result or 0) + int(dataset_bytes or 0)

    # 4. AI Stats
    token_stmt = select(func.coalesce(func.sum(AITokenUsage.total_tokens), 0)).where(
        func.extract("month", AITokenUsage.created_at) == now.month,
        func.extract("year", AITokenUsage.created_at) == now.year,
    )
    tokens_this_month = (await db.execute(token_stmt)).scalar_one()

    # AI Requests today
    ai_requests_today_stmt = select(func.count(AITokenUsage.id)).where(
        AITokenUsage.created_at >= today_start,
    )
    ai_requests_today = (await db.execute(ai_requests_today_stmt)).scalar_one()

    from app.models.ai_ops import AIProvider

    active_models_count = (
        await db.scalar(
            select(func.count(AIProvider.id)).where(AIProvider.is_active == True),
        )
        or 0
    )

    # 5. Billing
    mrr_result = await db.scalar(
        select(func.coalesce(func.sum(Tenant.mrr), 0.0)).where(
            Tenant.is_active == True, Tenant.is_deleted == False,
        ),
    )
    mrr = mrr_result or 0.0
    arr = mrr * 12

    from app.models.invitation import Invitation

    pending_invites = (
        await db.scalar(
            select(func.count(Invitation.id)).where(Invitation.status == "pending"),
        )
        or 0
    )

    return {
        "organizations": {
            "total": total_orgs,
            "active": active_orgs,
            "trial": trial_orgs,
        },
        "users": {
            "total": total_users,
            "logins_today": logins_today,
            "active_sessions": active_sessions,
        },
        "usage": {
            "total_datasets": total_datasets,
            "total_reports": total_reports,
            "storage_bytes": storage_bytes,
        },
        "ai": {
            "tokens_this_month": int(tokens_this_month),
            "requests_today": ai_requests_today,
            "active_models": active_models_count,
        },
        "billing": {
            "mrr": mrr,
            "arr": arr,
        },
        "system": {
            "uptime_seconds": int(time.time() - APP_STARTUP_TIME),
            "error_rate_percentage": request_summary()["error_rate"],
            "avg_response_time_ms": request_summary()["avg_response_ms"],
            "cpu_percent": psutil.cpu_percent(interval=None),
            "memory_percent": psutil.virtual_memory().percent,
            "pending_invitations": pending_invites,
        },
    }


@router.get("/usage-trends", summary="Global platform usage trends (V2 Dashboard)")
async def usage_trends(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import func

    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)

    # Group AI tokens by day
    # Note: Depending on the DB (Postgres/SQLite), func.date() works differently.
    # We will just extract year, month, day to be safe across dialects.
    stmt = (
        select(
            func.extract("year", AITokenUsage.created_at).label("y"),
            func.extract("month", AITokenUsage.created_at).label("m"),
            func.extract("day", AITokenUsage.created_at).label("d"),
            func.sum(AITokenUsage.total_tokens).label("tokens"),
        )
        .where(AITokenUsage.created_at >= thirty_days_ago)
        .group_by(
            func.extract("year", AITokenUsage.created_at),
            func.extract("month", AITokenUsage.created_at),
            func.extract("day", AITokenUsage.created_at),
        )
    )
    result = await db.execute(stmt)
    rows = result.all()

    # Map to dict: "YYYY-MM-DD" -> tokens
    usage_by_date = {}
    for r in rows:
        key = f"{int(r.y):04d}-{int(r.m):02d}-{int(r.d):02d}"
        usage_by_date[key] = int(r.tokens)

    # Generate last 30 days to ensure continuity
    trends = []

    # Calculate % growth
    total_last_30 = sum(usage_by_date.values())

    for i in range(29, -1, -1):
        d = now - timedelta(days=i)
        d_str = d.strftime("%Y-%m-%d")

        # Format for frontend like "15th"
        day_num = d.day
        suffix = (
            "th"
            if 11 <= day_num <= 13
            else {1: "st", 2: "nd", 3: "rd"}.get(day_num % 10, "th")
        )
        date_label = f"{day_num}{suffix}"

        # Return real DB data (0 if none)
        val = usage_by_date.get(d_str, 0)

        trends.append({"date": date_label, "rows": val})

    previous_30 = await db.scalar(
        select(func.coalesce(func.sum(AITokenUsage.total_tokens), 0)).where(
            AITokenUsage.created_at >= thirty_days_ago - timedelta(days=30),
            AITokenUsage.created_at < thirty_days_ago,
        ),
    )
    # None when there is nothing to compare with
    growth = (
        round((total_last_30 - previous_30) / previous_30 * 100, 1)
        if previous_30
        else None
    )
    return {"trends": trends, "growth_percentage": growth}


@router.get("/tenants/{tenant_id}/stats", summary="Tenant usage statistics")
async def tenant_stats(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from app.models.dataset import Dataset
    from app.models.report import Report

    tenant_repo = TenantRepository(db)
    tenant = await tenant_repo.get_by_id(tenant_id)
    if not tenant:
        from app.core.exceptions import ResourceNotFoundException

        raise ResourceNotFoundException("Tenant", str(tenant_id))

    # User count
    user_count_stmt = select(func.count(User.id)).where(
        User.tenant_id == tenant_id, User.is_active == True,
    )
    user_count = (await db.execute(user_count_stmt)).scalar_one()

    # Dataset count
    ds_count_stmt = select(func.count(Dataset.id)).where(
        Dataset.tenant_id == tenant_id, Dataset.is_deleted == False,
    )

    # Report count
    rp_count_stmt = select(func.count(Report.id)).where(
        Report.tenant_id == tenant_id, Report.is_deleted == False,
    )
    async with tenant_route(tenant_id, db):
        ds_count = (await db.execute(ds_count_stmt)).scalar_one()
        rp_count = (await db.execute(rp_count_stmt)).scalar_one()

    # AI token usage this month
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    from sqlalchemy import and_

    token_stmt = select(func.coalesce(func.sum(AITokenUsage.total_tokens), 0)).where(
        and_(
            AITokenUsage.tenant_id == tenant_id,
            func.extract("month", AITokenUsage.created_at) == now.month,
            func.extract("year", AITokenUsage.created_at) == now.year,
        ),
    )
    tokens_used = (await db.execute(token_stmt)).scalar_one()

    # Cost this month
    cost_stmt = select(func.coalesce(func.sum(AITokenUsage.cost_usd), 0)).where(
        and_(
            AITokenUsage.tenant_id == tenant_id,
            func.extract("month", AITokenUsage.created_at) == now.month,
            func.extract("year", AITokenUsage.created_at) == now.year,
        ),
    )
    cost_usd = (await db.execute(cost_stmt)).scalar_one()

    return {
        "tenant_id": str(tenant_id),
        "tenant_name": tenant.name,
        "plan": tenant.plan,
        "users": user_count,
        "max_users": tenant.max_users,
        "datasets": ds_count,
        "reports": rp_count,
        "ai_tokens_this_month": int(tokens_used),
        "ai_tokens_quota": tenant.max_ai_tokens_per_month,
        "ai_cost_usd_this_month": round(float(cost_usd), 4),
    }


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
    from app.core.exceptions import ForbiddenException, ResourceNotFoundException
    from app.core.security import create_access_token, hash_token
    from app.models.user_session import UserSession
    from app.repositories.user import UserRepository
    from app.services.notification_service import NotificationService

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


@router.get("/audit-logs", summary="View platform-wide audit logs")
async def get_audit_logs(
    tenant_id: uuid.UUID | None = None,
    action: str | None = None,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    audit_repo = AuditLogRepository(db)
    if tenant_id:
        logs = await audit_repo.get_tenant_logs(tenant_id, action=action, limit=limit)
    else:
        from app.models.audit_log import AuditLog

        stmt = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)
        if action:
            stmt = stmt.where(AuditLog.action == action)
        result = await db.execute(stmt)
        logs = result.scalars().all()

    return [
        {
            "id": str(log.id),
            "action": log.action,
            "tenant_id": str(log.tenant_id) if log.tenant_id else None,
            "user_id": str(log.user_id) if log.user_id else None,
            "actor_user_id": str(log.actor_user_id) if log.actor_user_id else None,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "status": log.status,
            "created_at": log.created_at.isoformat(),
        }
        for log in logs
    ]


@router.get("/users", summary="List all users globally")
async def list_users(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    stmt = (
        select(User, Tenant.name.label("tenant_name"))
        .outerjoin(Tenant, User.tenant_id == Tenant.id)
        .order_by(User.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await db.execute(stmt)
    rows = result.all()

    # Total count for pagination
    total_count = await db.scalar(select(func.count(User.id))) or 0

    data = [
        {
            "id": str(r.User.id),
            "email": r.User.email,
            "full_name": r.User.full_name,
            "role": r.User.role,
            "tenant_id": str(r.User.tenant_id) if r.User.tenant_id else None,
            "tenant_name": r.tenant_name,
            "is_active": r.User.is_active,
            "created_at": r.User.created_at.isoformat(),
        }
        for r in rows
    ]
    return {"data": data, "total": total_count}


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
        from app.core.exceptions import ResourceNotFoundException

        raise ResourceNotFoundException("User", str(user_id))

    user.is_active = body.is_active
    await db.commit()

    return {"status": "success", "is_active": user.is_active}


@router.get("/tenants/analytics", summary="Global organization analytics")
async def tenant_analytics(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    # 1. Plan Distribution
    plan_stmt = (
        select(Tenant.plan, func.count(Tenant.id))
        .where(Tenant.is_deleted == False)
        .group_by(Tenant.plan)
    )
    plan_rows = (await db.execute(plan_stmt)).all()
    plan_distribution = [{"name": p.title(), "value": count} for p, count in plan_rows]

    # 2. Historical Growth (last 6 months)
    now = datetime.now(timezone.utc)
    months = [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "May",
        "Jun",
        "Jul",
        "Aug",
        "Sep",
        "Oct",
        "Nov",
        "Dec",
    ]

    growth = []
    dates_stmt = select(Tenant.created_at).where(Tenant.is_deleted == False)
    all_dates = (await db.execute(dates_stmt)).scalars().all()

    for start, end in _last_months(now, 7):
        growth.append(
            {
                "month": months[start.month - 1],
                "total": sum(1 for d in all_dates if _as_utc(d) < end),
                "new": sum(1 for d in all_dates if start <= _as_utc(d) < end),
            },
        )

    # 3. Top Organizations (by user count for now)
    top_orgs_stmt = (
        select(Tenant.name, func.count(User.id).label("users"))
        .outerjoin(User, User.tenant_id == Tenant.id)
        .where(Tenant.is_deleted == False)
        .group_by(Tenant.id)
        .order_by(func.count(User.id).desc())
        .limit(5)
    )
    top_orgs_rows = (await db.execute(top_orgs_stmt)).all()
    top_organizations = [
        {"name": name, "usage": users} for name, users in top_orgs_rows
    ]

    # 4. AI tokens used in the same months
    ai_trend = []
    for start, end in _last_months(now, 7):
        tokens = await db.scalar(
            select(func.coalesce(func.sum(AITokenUsage.total_tokens), 0)).where(
                AITokenUsage.created_at >= start, AITokenUsage.created_at < end,
            ),
        )
        ai_trend.append({"month": months[start.month - 1], "tokens": int(tokens or 0)})

    return {
        "growth": growth,
        "plan_distribution": plan_distribution,
        "top_organizations": top_organizations,
        "ai_usage_trend": ai_trend,
    }


@router.get("/tenants/{tenant_id}/activity", summary="Tenant activity timeline")
async def get_tenant_activity(
    tenant_id: uuid.UUID,
    limit: int = 20,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from sqlalchemy import desc

    from app.models.audit_log import AuditLog

    result = await db.execute(
        select(AuditLog)
        .where(AuditLog.tenant_id == tenant_id)
        .order_by(desc(AuditLog.created_at))
        .limit(limit),
    )
    logs = result.scalars().all()
    return [
        {
            "id": str(log.id),
            "action": log.action,
            "module": log.module,
            "user": getattr(log, "user_email", "system"),
            "ip": log.ip_address or "—",
            "severity": getattr(log, "severity", "info"),
            "status": log.status,
            "timestamp": log.created_at.isoformat(),
        }
        for log in logs
    ]


@router.get("/revenue", summary="Global revenue metrics")
async def get_revenue_metrics(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from datetime import datetime, timedelta, timezone

    from app.models.invoice import Invoice

    total_mrr = (
        await db.scalar(
            select(func.coalesce(func.sum(Tenant.mrr), 0.0)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0.0
    )

    active_count = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0
    )

    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)
    cancelled_count = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.is_active == False,
                Tenant.updated_at >= thirty_days_ago,
                Tenant.is_deleted == False,
            ),
        )
        or 0
    )
    churn_rate = round(
        (cancelled_count / max(active_count + cancelled_count, 1)) * 100, 2,
    )

    total_invoice_revenue = (
        await db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0.0)).where(
                Invoice.status == "paid",
            ),
        )
        or 0.0
    )

    return {
        "status": "success",
        "data": {
            "mrr": round(total_mrr, 2),
            "arr": round(total_mrr * 12, 2),
            "total_revenue": round(total_invoice_revenue, 2),
            "active_subscriptions": active_count,
            "churn_rate": churn_rate,
            "avg_revenue_per_user": round(total_mrr / max(active_count, 1), 2),
        },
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
        from sqlalchemy import text

        result = await db.execute(
            text("SELECT count(*) FROM pg_stat_activity WHERE state = 'active'"),
        )
        active_connections = result.scalar()
    except Exception:
        active_connections = 0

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


@router.get("/subscriptions", summary="List all SaaS subscriptions")
async def list_subscriptions(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_superuser),
):
    from sqlalchemy import desc

    from app.models.invoice import Invoice

    # Note: The following loop executes an N+1 query (one per tenant).
    # This is acceptable for an admin dashboard with small limits.
    stmt = (
        select(Tenant)
        .where(Tenant.is_deleted == False)
        .order_by(desc(Tenant.created_at))
        .limit(limit)
        .offset(offset)
    )
    result = await db.execute(stmt)
    tenants = result.scalars().all()
    total = (
        await db.scalar(select(func.count(Tenant.id)).where(Tenant.is_deleted == False))
        or 0
    )

    tenant_ids = [t.id for t in tenants]

    # Efficiently fetch latest invoice per tenant
    last_invoices_map = {}
    if tenant_ids:
        inv_stmt = (
            select(Invoice)
            .where(Invoice.tenant_id.in_(tenant_ids))
            .order_by(Invoice.tenant_id, desc(Invoice.invoice_date))
        )
        inv_res = await db.execute(inv_stmt)
        for inv in inv_res.scalars():
            if inv.tenant_id not in last_invoices_map:
                last_invoices_map[inv.tenant_id] = inv

    data = []
    for t in tenants:
        last_inv = last_invoices_map.get(t.id)
        data.append(
            {
                "id": str(t.id),
                "name": t.name,
                "plan": t.plan.title(),
                "mrr": t.mrr,
                "status": "active" if t.is_active else "suspended",
                "billing_cycle": getattr(t, "billing_cycle", "monthly"),
                "created_at": t.created_at.isoformat(),
                "last_payment": last_inv.invoice_date.isoformat() if last_inv else None,
                "last_payment_amount": last_inv.amount if last_inv else 0.0,
                "last_payment_status": (
                    last_inv.status.value
                    if last_inv and hasattr(last_inv.status, "value")
                    else (last_inv.status if last_inv else None)
                ),
            },
        )
    return {"data": data, "total": total}
