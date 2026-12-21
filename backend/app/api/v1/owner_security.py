import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.models.audit_log import AuditLog
from app.models.auth import LoginHistory
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from app.services.audit_service import AuditService
from app.services.platform_stats import iso, per_day, utc_now

router = APIRouter()

ADMIN_ROLES = ("owner", "org_admin")


def _known(value: str | None) -> str | None:
    return None if not value or value.lower().startswith("unknown") else value


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """2-step sign-in, open sessions, failed sign-ins and support access."""
    now = utc_now()
    month = now - timedelta(days=30)
    sessions, people = (
        await db.execute(
            select(
                func.count(UserSession.id), func.count(func.distinct(UserSession.user_id)),
            ).where(UserSession.is_active == True, UserSession.expires_at > now),
        )
    ).one()
    users, protected = (
        await db.execute(
            select(
                func.count(User.id), func.sum(case((User.mfa_enabled == True, 1), else_=0)),
            ).where(User.is_active == True),
        )
    ).one()
    admins = (
        await db.execute(
            select(User, Tenant.name)
            .outerjoin(Tenant, User.tenant_id == Tenant.id)
            .where(
                User.is_active == True,
                User.mfa_enabled == False,
                or_(User.role.in_(ADMIN_ROLES), User.is_owner == True),
            )
            .order_by(User.is_owner.desc(), Tenant.name, User.email)
            .limit(100),
        )
    ).all()
    locked = (
        await db.execute(
            select(User, Tenant.name)
            .outerjoin(Tenant, User.tenant_id == Tenant.id)
            .where(User.locked_until > now)
            .order_by(desc(User.locked_until)),
        )
    ).all()
    support = (
        await db.execute(
            select(AuditLog, Tenant.name, User.full_name, User.email)
            .outerjoin(Tenant, AuditLog.tenant_id == Tenant.id)
            .outerjoin(User, AuditLog.user_id == User.id)
            .where(AuditLog.action == "admin.impersonate", AuditLog.created_at >= month)
            .order_by(desc(AuditLog.created_at)),
        )
    ).all()
    failed = await db.scalar(
        select(func.count(LoginHistory.id)).where(
            LoginHistory.success == False, LoginHistory.created_at >= month,
        ),
    )

    def person(user: User, organization: str | None) -> dict:
        return {
            "id": str(user.id),
            "name": user.full_name,
            "email": user.email,
            "role": user.role,
            "organization": organization,
        }

    return {
        "sessions": {"open": sessions, "people": people},
        "two_step": {"users": users, "protected": int(protected or 0)},
        "failed_sign_ins_30d": failed or 0,
        "daily_sign_ins": await per_day(
            db, LoginHistory.created_at, 30,
            {
                "succeeded": func.sum(case((LoginHistory.success == True, 1), else_=0)),
                "failed": func.sum(case((LoginHistory.success == False, 1), else_=0)),
            },
        ),
        "admins_without_two_step": [person(user, name) for user, name in admins],
        "locked_accounts": [
            {**person(user, name), "locked_until": iso(user.locked_until)}
            for user, name in locked
        ],
        "support_access_30d": [
            {
                "id": str(log.id),
                "user": full_name or email,
                "organization": organization,
                "reason": (log.extra_metadata or {}).get("reason"),
                "created_at": iso(log.created_at),
            }
            for log, organization, full_name, email in support
        ],
    }


@router.get("/sign-ins")
async def get_sign_ins(
    failed_only: bool = False,
    search: str | None = None,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Sign-in attempts of existing accounts, the newest first."""
    where = []
    if failed_only:
        where.append(LoginHistory.success == False)
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(
            or_(
                User.full_name.ilike(like), User.email.ilike(like),
                Tenant.name.ilike(like), LoginHistory.ip_address.ilike(like),
            ),
        )
    query = (
        select(LoginHistory, User.full_name, User.email, Tenant.name)
        .join(User, LoginHistory.user_id == User.id)
        .outerjoin(Tenant, User.tenant_id == Tenant.id)
        .where(*where)
    )
    rows = (
        await db.execute(query.order_by(desc(LoginHistory.created_at)).limit(limit).offset(offset))
    ).all()
    return {
        "total": await db.scalar(query.with_only_columns(func.count(LoginHistory.id))) or 0,
        "data": [
            {
                "id": str(entry.id),
                "name": full_name,
                "email": email,
                "organization": organization,
                "success": entry.success,
                "failure_reason": entry.failure_reason,
                "browser": _known(entry.browser),
                "os": _known(entry.os),
                "ip_address": entry.ip_address,
                "created_at": iso(entry.created_at),
            }
            for entry, full_name, email, organization in rows
        ],
    }


@router.get("/sessions")
async def get_sessions(
    search: str | None = None,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Devices that are signed in right now. Unknown values stay empty."""
    where = [UserSession.is_active == True, UserSession.expires_at > utc_now()]
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(
            or_(
                User.full_name.ilike(like), User.email.ilike(like),
                Tenant.name.ilike(like), UserSession.ip_address.ilike(like),
            ),
        )
    query = (
        select(UserSession, User, Tenant.name)
        .join(User, UserSession.user_id == User.id)
        .outerjoin(Tenant, User.tenant_id == Tenant.id)
        .where(*where)
    )
    rows = (
        await db.execute(
            query.order_by(desc(UserSession.last_active_at)).limit(limit).offset(offset),
        )
    ).all()
    return {
        "total": await db.scalar(query.with_only_columns(func.count(UserSession.id))) or 0,
        "data": [
            {
                "id": str(session.id),
                "user_id": str(user.id),
                "name": user.full_name,
                "email": user.email,
                "role": user.role,
                "organization": organization,
                "device": _known(session.device_name),
                "os": _known(session.os),
                "browser": _known(session.browser),
                "ip_address": session.ip_address,
                "location": _known(session.location),
                "last_active_at": iso(session.last_active_at),
                "created_at": iso(session.created_at),
            }
            for session, user, organization in rows
        ],
    }


@router.delete("/sessions/{session_id}")
async def end_session(
    session_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
) -> Any:
    """Sign a device out. It takes effect with its next request."""
    row = (
        await db.execute(
            select(UserSession, User.tenant_id)
            .join(User, UserSession.user_id == User.id)
            .where(UserSession.id == session_id),
        )
    ).one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Session not found")
    session, tenant_id = row
    session.is_active = False
    await AuditService.log(
        db, "security.session_ended", user_id=session.user_id, actor_user_id=owner.id,
        tenant_id=tenant_id, resource_type="session", resource_id=str(session.id),
    )
    await db.commit()
    return {"status": "success"}
