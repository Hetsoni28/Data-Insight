import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.api.deps import get_db, require_owner
from app.models.audit_log import AuditLog
from app.models.tenant import Tenant
from app.models.user import User
from app.services.platform_stats import iso, utc_now

router = APIRouter()


def _area(action: str) -> str:
    """Actions are named "area.what_happened", for example "dataset.upload"."""
    return action.split(".", 1)[0].lower() if "." in action else "account"


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """How much is in the log, and which areas it can be filtered by."""
    now = utc_now()
    this_month = AuditLog.created_at >= now - timedelta(days=30)
    total, last_day, last_month, failed, people = (
        await db.execute(
            select(
                func.count(AuditLog.id),
                func.sum(case((AuditLog.created_at >= now - timedelta(days=1), 1), else_=0)),
                func.sum(case((this_month, 1), else_=0)),
                func.sum(case(((func.lower(AuditLog.status) == "failure") & this_month, 1), else_=0)),
                func.count(
                    func.distinct(
                        case(
                            (this_month, func.coalesce(AuditLog.actor_user_id, AuditLog.user_id)),
                        ),
                    ),
                ),
            ),
        )
    ).one()
    areas: dict[str, int] = {}
    for action, count in (
        await db.execute(select(AuditLog.action, func.count(AuditLog.id)).group_by(AuditLog.action))
    ).tuples():
        areas[_area(action)] = areas.get(_area(action), 0) + count
    return {
        "total": total,
        "last_24h": int(last_day or 0),
        "last_30d": int(last_month or 0),
        "failed_30d": int(failed or 0),
        "people_30d": people,
        "areas": [
            {"area": area, "events": count}
            for area, count in sorted(areas.items(), key=lambda item: -item[1])
        ],
    }


@router.get("/events")
async def get_events(
    limit: int = Query(50, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    area: str | None = Query(None, max_length=50),
    status: str | None = Query(None, pattern="^(success|failure)$"),
    tenant_id: uuid.UUID | None = None,
    days: int | None = Query(None, ge=1, le=3650),
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Who did what, the newest first."""
    actor, member = aliased(User), aliased(User)
    where = []
    if area == "account":
        where.append(or_(AuditLog.action.like("account.%"), ~AuditLog.action.contains(".")))
    elif area:
        where.append(AuditLog.action.like(f"{area}.%"))
    if status:
        where.append(func.lower(AuditLog.status) == status)
    if tenant_id:
        where.append(AuditLog.tenant_id == tenant_id)
    if days:
        where.append(AuditLog.created_at >= utc_now() - timedelta(days=days))
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(
            or_(
                *(
                    column.ilike(like)
                    for column in (
                        AuditLog.action, AuditLog.ip_address, Tenant.name,
                        actor.full_name, actor.email, member.full_name, member.email,
                    )
                ),
            ),
        )
    query = (
        select(
            AuditLog,
            Tenant.name,
            func.coalesce(actor.full_name, actor.email, member.full_name, member.email),
            func.coalesce(actor.email, member.email),
        )
        .outerjoin(Tenant, AuditLog.tenant_id == Tenant.id)
        .outerjoin(actor, AuditLog.actor_user_id == actor.id)
        .outerjoin(member, AuditLog.user_id == member.id)
        .where(*where)
    )
    rows = (
        await db.execute(query.order_by(desc(AuditLog.created_at)).limit(limit).offset(offset))
    ).all()
    total = await db.scalar(query.with_only_columns(func.count(AuditLog.id)))
    return {
        "total": total or 0,
        "data": [
            {
                "id": str(log.id),
                "action": log.action,
                "area": _area(log.action),
                "status": (log.status or "success").lower(),
                "organization": organization,
                "user_name": name,
                "user_email": email,
                "ip_address": log.ip_address,
                "resource_type": log.resource_type,
                "resource_id": log.resource_id,
                "details": log.extra_metadata,
                "old_value": log.old_value,
                "new_value": log.new_value,
                "created_at": iso(log.created_at),
            }
            for log, organization, name, email in rows
        ],
    }
