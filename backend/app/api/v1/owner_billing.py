import re
import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from loguru import logger
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.core.tenant_cache import clear_tenant_cache
from app.models.ai_token_usage import AITokenUsage
from app.models.billing_activity import BillingActivity
from app.models.invoice import Invoice, InvoiceStatus
from app.models.resource_request import ResourceRequest, ResourceRequestStatus
from app.models.tenant import PlanType, Tenant
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.billing import cancel_stripe_subscription
from app.services.entitlements import apply_plan
from app.services.notification_service import NotificationService
from app.services.platform_stats import iso, percent_change, utc_now
from app.services.tenant import TenantService

router = APIRouter()

EXISTS = Tenant.is_deleted == False
ACTIVE = Tenant.is_active == True


@router.get("/overview")
async def get_billing_overview(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    """Subscriptions, payments and AI cost. Amounts are in dollars."""
    now = utc_now()
    since = now - timedelta(days=30)

    async def invoices(status: InvoiceStatus, *where) -> tuple[int, float]:
        count, amount = (
            await db.execute(
                select(func.count(Invoice.id), func.sum(Invoice.amount)).where(
                    Invoice.status == status, *where,
                ),
            )
        ).one()
        return count, round(float(amount or 0), 2)

    active = await db.scalar(select(func.count(Tenant.id)).where(EXISTS, ACTIVE)) or 0
    paying, mrr = (
        await db.execute(
            select(func.count(Tenant.id), func.sum(Tenant.mrr)).where(
                EXISTS, ACTIVE, Tenant.mrr > 0,
            ),
        )
    ).one()
    mrr = float(mrr or 0)
    cancelled = (
        await db.scalar(
            select(func.count(func.distinct(BillingActivity.tenant_id))).where(
                BillingActivity.event_type == "subscription_canceled",
                BillingActivity.created_at >= since,
            ),
        )
        or 0
    )
    plans = (
        await db.execute(
            select(Tenant.plan, func.count(Tenant.id), func.sum(Tenant.mrr))
            .where(EXISTS, ACTIVE)
            .group_by(Tenant.plan)
            .order_by(desc(func.sum(Tenant.mrr))),
        )
    ).all()

    _count, collected = await invoices(InvoiceStatus.paid, Invoice.invoice_date >= since)
    _count, before = await invoices(
        InvoiceStatus.paid,
        Invoice.invoice_date >= since - timedelta(days=30),
        Invoice.invoice_date < since,
    )
    _count, collected_total = await invoices(InvoiceStatus.paid)
    failed_count, failed_amount = await invoices(InvoiceStatus.failed)
    overdue_count, overdue_amount = await invoices(
        InvoiceStatus.pending, Invoice.due_date < now,
    )
    ai_cost = float(
        await db.scalar(
            select(func.sum(AITokenUsage.cost_usd)).where(AITokenUsage.created_at >= since),
        )
        or 0,
    )
    return {
        "mrr": round(mrr, 2),
        "arr": round(mrr * 12, 2),
        "active": active,
        "paying": paying,
        "average_mrr": round(mrr / paying, 2) if paying else None,
        "cancelled_30d": cancelled,
        "collected_30d": collected,
        "collected_change": percent_change(collected, before),
        "collected_total": collected_total,
        "failed": {"count": failed_count, "amount": failed_amount},
        "overdue": {"count": overdue_count, "amount": overdue_amount},
        "ai_cost_30d": round(ai_cost, 2),
        # Share of the money that came in over the same 30 days
        "ai_cost_share": round(ai_cost / collected * 100, 1) if collected else None,
        "plans": [
            {"plan": plan, "organizations": count, "mrr": round(float(amount or 0), 2)}
            for plan, count, amount in plans
        ],
    }


@router.get("/organizations")
async def get_subscriptions(
    search: str | None = None,
    plan: PlanType | None = None,
    status: str | None = Query(None, pattern="^(active|suspended|cancelled)$"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Every organization with its plan, renewal and payments."""
    where = [EXISTS]
    if search and search.strip():
        where.append(Tenant.name.ilike(f"%{search.strip()}%"))
    if plan:
        where.append(Tenant.plan == plan.value)
    if status == "active":
        where.append(ACTIVE)
    elif status:
        where.append(Tenant.is_active == False)
        ended = Tenant.subscription_status == "canceled"
        where.append(ended if status == "cancelled" else ~ended)

    tenants = (
        await db.scalars(
            select(Tenant).where(*where)
            .order_by(desc(Tenant.mrr), Tenant.name).offset(skip).limit(limit),
        )
    ).all()
    ids = [t.id for t in tenants]
    people = dict(
        (
            await db.execute(
                select(User.tenant_id, func.count(User.id))
                .where(User.tenant_id.in_(ids), User.is_active == True)
                .group_by(User.tenant_id),
            )
        ).tuples().all(),
    )
    paid = {
        row.tenant_id: row
        for row in (
            await db.execute(
                select(
                    Invoice.tenant_id,
                    func.sum(Invoice.amount).label("total"),
                    func.max(Invoice.invoice_date).label("last"),
                )
                .where(Invoice.tenant_id.in_(ids), Invoice.status == InvoiceStatus.paid)
                .group_by(Invoice.tenant_id),
            )
        ).all()
    }

    def state(tenant: Tenant) -> str:
        if tenant.is_active:
            return "active"
        return "cancelled" if tenant.subscription_status == "canceled" else "suspended"

    return {
        "total": await db.scalar(select(func.count(Tenant.id)).where(*where)) or 0,
        "data": [
            {
                "id": str(t.id),
                "name": t.name,
                "plan": t.plan,
                "status": state(t),
                "billing_cycle": t.billing_cycle,
                "mrr": round(float(t.mrr or 0), 2),
                "users": people.get(t.id, 0),
                "max_users": t.max_users,
                "current_period_end": iso(t.current_period_end),
                "cancel_at": iso(t.cancel_at),
                "in_stripe": bool(t.stripe_subscription_id),
                "db_connection_type": t.db_connection_type,
                "provisioning_status": t.provisioning_status,
                "paid_total": round(float(paid[t.id].total), 2) if t.id in paid else 0.0,
                "last_payment_at": iso(paid[t.id].last) if t.id in paid else None,
                "created_at": iso(t.created_at),
            }
            for t in tenants
        ],
    }


@router.get("/invoices")
async def get_invoices(
    tenant_id: uuid.UUID | None = None,
    status: InvoiceStatus | None = None,
    search: str | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """The invoices of all organizations, the newest first."""
    where = []
    if tenant_id:
        where.append(Invoice.tenant_id == tenant_id)
    if status:
        where.append(Invoice.status == status)
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(or_(Tenant.name.ilike(like), Invoice.stripe_invoice_id.ilike(like)))
    query = (
        select(Invoice, Tenant.name)
        .join(Tenant, Invoice.tenant_id == Tenant.id)
        .where(*where)
    )
    rows = (
        await db.execute(query.order_by(desc(Invoice.invoice_date)).offset(skip).limit(limit))
    ).all()
    return {
        "total": await db.scalar(select(func.count()).select_from(query.subquery())) or 0,
        "data": [
            {
                "id": str(invoice.id),
                "number": invoice.stripe_invoice_id or str(invoice.id)[:8].upper(),
                "organization": organization,
                "amount": float(invoice.amount),
                "currency": invoice.currency,
                "status": invoice.status.value,
                "invoice_date": iso(invoice.invoice_date),
                "due_date": iso(invoice.due_date),
                "pdf_url": invoice.pdf_url,
            }
            for invoice, organization in rows
        ],
    }


# ─── Requests for more capacity ───────────────────────────────────────────────


class RequestAnswer(BaseModel):
    status: ResourceRequestStatus
    note: str | None = Field(default=None, max_length=1000)


@router.get("/requests")
async def get_capacity_requests(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """What organizations asked for: more storage, AI tokens or their own database."""
    rows = (
        await db.execute(
            select(ResourceRequest, Tenant.name, User.full_name, User.email)
            .join(Tenant, ResourceRequest.tenant_id == Tenant.id)
            .outerjoin(User, ResourceRequest.user_id == User.id)
            .order_by(desc(ResourceRequest.created_at))
            .offset(skip)
            .limit(limit),
        )
    ).all()
    return {
        "total": await db.scalar(select(func.count(ResourceRequest.id))) or 0,
        "data": [
            {
                "id": str(request.id),
                "organization": organization,
                "user": full_name or email,
                "resource_type": request.resource_type,
                "current_capacity": request.current_capacity,
                "requested_capacity": request.requested_capacity,
                "reason": request.business_reason,
                "status": request.status,
                "note": request.admin_notes,
                "created_at": iso(request.created_at),
            }
            for request, organization, full_name, email in rows
        ],
    }


@router.patch("/requests/{request_id}")
async def answer_capacity_request(
    request_id: uuid.UUID,
    answer: RequestAnswer,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
) -> Any:
    """Set the state of a request. The person who asked gets a notification.

    This does not change any limit: that happens with the organization's plan.
    """
    request = await db.get(ResourceRequest, request_id)
    if not request:
        raise HTTPException(status_code=404, detail="Request not found")
    request.status = answer.status.value
    if answer.note is not None:
        request.admin_notes = answer.note.strip() or None
    if answer.status == ResourceRequestStatus.completed:
        request.completed_at = utc_now()

    what = request.resource_type.replace("_", " ")
    state = answer.status.value.replace("_", " ")
    await NotificationService.create_notification(
        db,
        title=f"Your request for more {what}: {state}",
        message=request.admin_notes or f"The request for {request.requested_capacity} is now: {state}.",
        category="Billing",
        notif_type="billing.resource_request",
        tenant_id=request.tenant_id,
        user_id=request.user_id,
    )
    await AuditService.log(
        db, "billing.request_answered", user_id=owner.id, actor_user_id=owner.id,
        tenant_id=request.tenant_id, resource_type="resource_request",
        resource_id=str(request.id), extra_metadata={"status": answer.status.value},
    )
    await db.commit()
    return {"id": str(request.id), "status": request.status, "note": request.admin_notes}


@router.post("/{tenant_id}/toggle-status")
async def toggle_subscription_status(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Toggle a tenant's active status."""
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    await TenantService(db).set_active(tenant, not tenant.is_active)

    # Log the billing activity
    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="subscription_updated",
        description=f"Subscription {'activated' if tenant.is_active else 'suspended'}",
        metadata_json={"is_active": tenant.is_active},
        actor_id=current_user.id,
    )
    db.add(activity)
    await db.commit()

    return {"status": "success", "is_active": tenant.is_active}


class UpgradeRequest(BaseModel):
    plan: PlanType


@router.post("/{tenant_id}/upgrade")
async def change_tenant_plan(
    tenant_id: uuid.UUID,
    payload: UpgradeRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Put a tenant on another plan, including its limits. Does not touch Stripe."""
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    previous = tenant.plan
    apply_plan(tenant, payload.plan)
    db.add(
        BillingActivity(
            tenant_id=tenant.id,
            event_type="subscription_updated",
            description=f"Plan changed from {previous} to {tenant.plan}",
            metadata_json={"from": previous, "to": tenant.plan},
            actor_id=current_user.id,
        ),
    )
    await db.commit()
    await clear_tenant_cache(tenant.id, tenant.slug)
    return {"status": "success", "plan": tenant.plan}


@router.post("/{tenant_id}/cancel")
async def cancel_subscription(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Cancel a tenant's subscription in Stripe right away and suspend the tenant."""
    tenant = await db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    # Stripe first: if this fails, nothing changes and the owner sees an error
    try:
        stripe_cancelled = await cancel_stripe_subscription(tenant)
    except RuntimeError as exc:
        logger.error(f"[Billing] Cancelling tenant {tenant.id} failed: {exc}")
        raise HTTPException(
            status_code=502,
            detail="Stripe could not cancel this subscription, so nothing was changed.",
        )

    tenant.mrr = 0.0
    tenant.subscription_status = "canceled"
    await TenantService(db).set_active(
        tenant, False, reason="Your subscription has been cancelled.",
    )

    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="subscription_canceled",
        description="Subscription canceled",
        metadata_json={
            "reason": "owner_forced_cancellation",
            "stripe_cancelled": stripe_cancelled,
        },
        actor_id=current_user.id,
    )
    db.add(activity)
    await db.commit()

    return {"status": "success", "stripe_cancelled": stripe_cancelled}


# ─── SECURE PROVISIONING ENDPOINTS ───────────────────────────────────────────
# The raw DB URL is NEVER returned to the client — only provisioning status.
# All URLs are encrypted (Fernet) before writing to the database.


class ProvisionRequest(BaseModel):
    db_url: str  # Plain URL — encrypted on the server, never stored raw

    @field_validator("db_url")
    @classmethod
    def validate_url_format(cls, v: str) -> str:
        # Must look like a PostgreSQL connection string
        pattern = r"^(postgresql|postgres)(\+asyncpg)?://.+:.+@.+/.+"
        if not re.match(pattern, v):
            raise ValueError(
                "Invalid database URL format. "
                "Expected: postgresql://user:pass@host:port/dbname",
            )
        return v


async def _organization(db: AsyncSession, tenant_id: uuid.UUID) -> Tenant:
    tenant = await db.get(Tenant, tenant_id)
    if not tenant or tenant.is_deleted:
        raise HTTPException(status_code=404, detail="Tenant not found.")
    return tenant


def _log_provisioning(db: AsyncSession, tenant: Tenant, owner: User, text: str) -> None:
    # Never log the URL, not even encrypted
    db.add(
        BillingActivity(
            tenant_id=tenant.id,
            event_type="tenant_provisioning",
            description=text,
            metadata_json={"actor_id": str(owner.id)},
            actor_id=owner.id,
        ),
    )


@router.post("/{tenant_id}/provision")
async def provision_dedicated_db(
    tenant_id: uuid.UUID,
    payload: ProvisionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Test and save the connection of a dedicated database.

    The organization keeps using the shared database until /provision/start.
    """
    from app.services.provisioning import save_dedicated_database

    tenant = await _organization(db, tenant_id)
    _log_provisioning(db, tenant, current_user, "Dedicated database connection saved.")
    try:
        await save_dedicated_database(db, tenant, payload.db_url)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    return {
        "status": "pending",
        "db_connection_type": "shared",
        "message": (
            "Connection verified and saved. The organization stays on the shared "
            "database until you start the move."
        ),
    }


@router.post("/{tenant_id}/provision/start", status_code=202)
async def start_moving_to_dedicated_db(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Move the organization's content to its own database, in the background.

    Its members cannot work with datasets and reports until the move is finished.
    """
    from app.services.provisioning import start_move

    tenant = await _organization(db, tenant_id)
    if tenant.db_connection_type == "dedicated":
        raise HTTPException(
            status_code=400, detail="The organization already uses its own database.",
        )
    _log_provisioning(db, tenant, current_user, "Move to its own database started.")
    try:
        await start_move(db, tenant, current_user.id)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    return {"status": "migrating", "message": "The move has started."}


@router.post("/{tenant_id}/provision/cancel")
async def cancel_moving(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Cancel a move that does not finish. The data stays where it was."""
    from app.services.provisioning import cancel_move

    tenant = await _organization(db, tenant_id)
    _log_provisioning(db, tenant, current_user, "Move to another database cancelled.")
    try:
        await cancel_move(db, tenant)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    return {"status": tenant.provisioning_status, "message": "The move was cancelled."}


@router.get("/{tenant_id}/provisioning-status")
async def get_provisioning_status(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Return only the provisioning status of a tenant.
    The dedicated_db_url is NEVER included in the response — only metadata.
    """
    tenant = await _organization(db, tenant_id)

    return {
        "tenant_id": str(tenant.id),
        "tenant_name": tenant.name,
        "plan": tenant.plan,
        "db_connection_type": tenant.db_connection_type,
        "provisioning_status": tenant.provisioning_status,
        "provisioning_error": tenant.provisioning_error,
        # ❌ dedicated_db_url is intentionally EXCLUDED
        "has_dedicated_db": bool(tenant.dedicated_db_url),
    }


@router.post("/{tenant_id}/deprovision")
async def deprovision_tenant_db(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
) -> Any:
    """Return to the shared database.

    If the organization's content is in its own database, it is moved back first, in
    the background. The copy in the dedicated database is not deleted.
    """
    from app.services.provisioning import forget_dedicated_database, start_move

    tenant = await _organization(db, tenant_id)
    uses_own = tenant.db_connection_type == "dedicated"
    _log_provisioning(
        db,
        tenant,
        current_user,
        "Move back to the shared database started."
        if uses_own
        else "Dedicated database connection removed.",
    )
    try:
        if uses_own:
            await start_move(db, tenant, current_user.id)
        else:
            await forget_dedicated_database(db, tenant)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    if uses_own:
        return {"status": "migrating", "message": "The move back has started."}
    return {"status": "shared", "message": "The saved connection was removed."}


@router.get("/activity")
async def get_billing_activity(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
) -> Any:
    """Payments, plan changes and requests of all organizations, the newest first."""
    rows = (
        await db.execute(
            select(BillingActivity, Tenant.name, User.full_name, User.email)
            .join(Tenant, BillingActivity.tenant_id == Tenant.id)
            .outerjoin(User, BillingActivity.actor_id == User.id)
            .order_by(desc(BillingActivity.created_at))
            .offset(skip)
            .limit(limit),
        )
    ).all()
    return {
        "total": await db.scalar(select(func.count(BillingActivity.id))) or 0,
        "data": [
            {
                "id": str(activity.id),
                "organization": organization,
                "user": full_name or email,
                "type": activity.event_type,
                "description": activity.description,
                "created_at": iso(activity.created_at),
            }
            for activity, organization, full_name, email in rows
        ],
    }
