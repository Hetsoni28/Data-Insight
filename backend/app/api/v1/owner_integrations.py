from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.models.tenant import Tenant
from app.models.user import User
from app.models.webhook import Webhook
from app.models.webhook_delivery import WebhookDeliveryLog
from app.services.platform_stats import iso, per_day, utc_now

router = APIRouter()

DELIVERED = case((WebhookDeliveryLog.success == True, 1), else_=0)
FAILED = case((WebhookDeliveryLog.success == False, 1), else_=0)


@router.get("/webhooks")
async def get_webhooks(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """The webhooks of all organizations with their deliveries of the last 30 days."""
    stats = (
        select(
            WebhookDeliveryLog.webhook_id,
            func.count(WebhookDeliveryLog.id).label("deliveries"),
            func.sum(FAILED).label("failed"),
            func.avg(WebhookDeliveryLog.latency_ms).label("latency"),
        )
        .where(WebhookDeliveryLog.executed_at >= utc_now() - timedelta(days=30))
        .group_by(WebhookDeliveryLog.webhook_id)
        .subquery()
    )
    rows = (
        await db.execute(
            select(
                Webhook, Tenant.name.label("organization"),
                stats.c.deliveries, stats.c.failed, stats.c.latency,
            )
            .join(Tenant, Webhook.tenant_id == Tenant.id)
            .outerjoin(stats, Webhook.id == stats.c.webhook_id)
            .order_by(desc(Webhook.created_at)),
        )
    ).all()
    return {
        "data": [
            {
                "id": str(row.Webhook.id),
                "name": row.Webhook.name,
                "url": row.Webhook.url,
                "events": row.Webhook.events,
                "is_active": row.Webhook.is_active,
                "organization": row.organization,
                "deliveries_30d": row.deliveries or 0,
                "failed_30d": int(row.failed or 0),
                "avg_latency_ms": round(row.latency) if row.latency is not None else None,
                "last_triggered_at": iso(row.Webhook.last_triggered_at),
                "created_at": iso(row.Webhook.created_at),
            }
            for row in rows
        ],
        "daily": await per_day(
            db, WebhookDeliveryLog.executed_at, 30,
            {"delivered": func.sum(DELIVERED), "failed": func.sum(FAILED)},
        ),
    }


@router.get("/deliveries")
async def get_deliveries(
    failed_only: bool = False,
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """The latest webhook deliveries and why they failed."""
    where = [WebhookDeliveryLog.success == False] if failed_only else []
    rows = (
        await db.execute(
            select(WebhookDeliveryLog, Webhook.name, Tenant.name)
            .outerjoin(Webhook, WebhookDeliveryLog.webhook_id == Webhook.id)
            .outerjoin(Tenant, WebhookDeliveryLog.tenant_id == Tenant.id)
            .where(*where)
            .order_by(desc(WebhookDeliveryLog.executed_at))
            .limit(limit)
            .offset(offset),
        )
    ).all()
    return {
        "total": await db.scalar(select(func.count(WebhookDeliveryLog.id)).where(*where)) or 0,
        "data": [
            {
                "id": str(delivery.id),
                "webhook": webhook,
                "organization": organization,
                "success": delivery.success,
                "status_code": delivery.status_code,
                "latency_ms": delivery.latency_ms,
                "retries": delivery.retry_count,
                "error": delivery.error_message,
                "created_at": iso(delivery.executed_at),
            }
            for delivery, webhook, organization in rows
        ],
    }
