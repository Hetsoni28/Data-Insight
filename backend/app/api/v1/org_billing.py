import uuid
from datetime import datetime, timedelta, timezone

import stripe
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_org_admin, get_db
from app.core.config import settings
from app.core.exceptions import found
from app.models.ai_token_usage import AITokenUsage
from app.models.billing_activity import BillingActivity
from app.models.dataset import Dataset
from app.models.invoice import Invoice, InvoiceStatus
from app.models.rental_contract import ContractStatus, ContractType, RentalContract
from app.models.report import Report
from app.models.resource_request import (
    ResourceRequest,
    ResourceRequestStatus,
)
from app.models.storage import StorageFile
from app.models.tenant import PlanType, Tenant
from app.models.user import User
from app.services import billing as billing_service
from app.services import entitlements
from app.services.notification_service import NotificationService

router = APIRouter()

# ── Schemas ───────────────────────────────────────────────────────────────────


class CheckoutRequest(BaseModel):
    plan: str


class CheckoutResponse(BaseModel):
    checkout_url: str


class PortalResponse(BaseModel):
    portal_url: str


class CouponRequest(BaseModel):
    code: str


class CouponResponse(BaseModel):
    valid: bool
    discount_pct: float | None = None
    description: str | None = None


class CancelRequest(BaseModel):
    reason: str


class PlanInquiry(BaseModel):
    message: str = Field("", max_length=2000)


class CreateResourceRequestPayload(BaseModel):
    resource_type: str = Field(
        ..., description="storage | database | ai_tokens | compute | backup | custom",
    )
    requested_capacity: str = Field(
        ..., description="e.g. +500 GB Storage, NVMe Tier 2 DB",
    )
    current_capacity: str | None = Field(None, description="e.g. 500 GB")
    business_reason: str = Field(
        ..., min_length=5, description="Business justification for additional capacity",
    )


# ── Helper for Contract Resolution ───────────────────────────────────────────


async def _get_or_create_tenant_contract(
    tenant: Tenant, db: AsyncSession,
) -> RentalContract:
    """Retrieve or initialize the authoritative RentalContract for the tenant.
    """
    newest = (
        select(RentalContract)
        .where(RentalContract.tenant_id == tenant.id)
        .order_by(RentalContract.created_at.desc())
        .limit(1)
    )
    contract = await db.scalar(newest)
    if contract:
        return contract

    # The billing page sends several requests at once. Only the first creates the
    # contract, the others wait here for it.
    await db.execute(select(Tenant.id).where(Tenant.id == tenant.id).with_for_update())
    contract = await db.scalar(newest)
    if contract:
        return contract

    # Auto-initialize a default contract matching tenant's configuration
    is_custom = tenant.plan == PlanType.custom

    contract_number = f"CNT-{datetime.now(timezone.utc).year}-{tenant.slug.upper()[:4]}-{str(tenant.id)[:4].upper()}"
    start = tenant.created_at or datetime.now(timezone.utc)
    renewal = getattr(tenant, "current_period_end", None) or (
        start + timedelta(days=365)
    )

    base_monthly = settings.DEFAULT_CONTRACT_BASE_MONTHLY if not is_custom else settings.DEFAULT_CONTRACT_BASE_MONTHLY * 2
    annual_val = base_monthly * 12
    discount = 30000.0 if not is_custom else 50000.0
    contracted_annual = annual_val - discount

    contract = RentalContract(
        tenant_id=tenant.id,
        contract_number=contract_number,
        contract_type=(
            ContractType.custom_global_license.value
            if is_custom
            else ContractType.dedicated_system_rental.value
        ),
        status=ContractStatus.active.value,
        start_date=start,
        end_date=renewal,
        renewal_date=renewal,
        billing_cycle=tenant.billing_cycle or "annual",
        base_price_monthly=base_monthly,
        annual_contract_value=annual_val,
        annual_discount=discount,
        contracted_annual_amount=contracted_annual,
        currency=tenant.currency or "USD",
        payment_terms="Annual Advance (Net 30)",
        support_tier="Email",
        sla_guarantee="Not agreed",
        deployment_model="Hosted by Data Insight",
        notes=f"Contract for {tenant.name}.",
    )
    try:
        db.add(contract)
        await db.commit()
    except (IntegrityError, OperationalError):
        # Another request of the same page made it first: use that one
        await db.rollback()
        await db.refresh(tenant)  # the rollback expired it, and callers still read it
        made = await db.scalar(newest)
        if made is None:
            raise
        return made
    await db.refresh(contract)
    return contract


def _contracted_limits(tenant: Tenant) -> tuple[int | None, int | None]:
    """(storage in GB, AI tokens per month). None means unlimited."""
    storage, tokens = tenant.max_storage_gb, tenant.max_ai_tokens_per_month
    return (
        None if storage >= entitlements.UNLIMITED_STORAGE_GB else storage,
        None if tokens >= entitlements.UNLIMITED_AI_TOKENS else tokens,
    )


# ── Endpoints ─────────────────────────────────────────────────────────────────


@router.get("/summary", summary="Get billing & rental summary for the organization")
async def get_summary(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns plan, status, mrr, contract dates, and rental parameters."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    contract = await _get_or_create_tenant_contract(tenant, db)

    return {
        "plan": (
            tenant.plan.value if isinstance(tenant.plan, PlanType) else str(tenant.plan)
        ),
        "subscription_status": getattr(tenant, "subscription_status", "active"),
        "billing_cycle": contract.billing_cycle or tenant.billing_cycle or "annual",
        "currency": contract.currency or tenant.currency or "USD",
        "current_period_end": contract.renewal_date
        or getattr(tenant, "current_period_end", None),
        "cancel_at": getattr(tenant, "cancel_at", None),
        "mrr": (
            contract.base_price_monthly
            if (tenant.mrr is None or tenant.mrr == 0)
            else tenant.mrr
        ),
        "contract_number": contract.contract_number,
        "contract_type": contract.contract_type,
        "annual_contract_value": contract.annual_contract_value,
        "contracted_annual_amount": contract.contracted_annual_amount,
        "trial_ends_at": tenant.trial_ends_at,
        "seats_purchased": getattr(tenant, "seats_purchased", 0),
        "has_stripe_subscription": bool(tenant.stripe_subscription_id),
        "dedicated_db": tenant.db_connection_type == "dedicated"
        or tenant.plan == PlanType.enterprise
        or tenant.plan == PlanType.custom,
        "dedicated_db_url": None,  # NEVER expose connection strings
    }


@router.get("/contract", summary="Get authoritative rental contract details")
async def get_contract_details(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns full enterprise rental contract terms and metadata."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    contract = await _get_or_create_tenant_contract(tenant, db)
    return {
        "id": str(contract.id),
        "contract_number": contract.contract_number,
        "contract_type": contract.contract_type,
        "status": contract.status,
        "start_date": contract.start_date,
        "end_date": contract.end_date,
        "renewal_date": contract.renewal_date,
        "billing_cycle": contract.billing_cycle,
        "base_price_monthly": contract.base_price_monthly,
        "annual_contract_value": contract.annual_contract_value,
        "annual_discount": contract.annual_discount,
        "contracted_annual_amount": contract.contracted_annual_amount,
        "currency": contract.currency,
        "payment_terms": contract.payment_terms,
        "document_url": contract.document_url,
        "notes": contract.notes,
    }


@router.get("/resources", summary="Get rented system resource allocations and specs")
async def get_rented_resources(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns detailed specs of the rented database, storage, AI engine, compute & backup."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    # Real storage metrics
    files_count = (
        await db.scalar(
            select(func.count(StorageFile.id)).where(StorageFile.tenant_id == tenant.id),
        )
        or 0
    )
    datasets_count = (
        await db.scalar(
            select(func.count(Dataset.id)).where(Dataset.tenant_id == tenant.id),
        )
        or 0
    )
    reports_count = (
        await db.scalar(
            select(func.count(Report.id)).where(Report.tenant_id == tenant.id),
        )
        or 0
    )

    # AI usage per feature, for the same month as the quota
    month_start = datetime.now(timezone.utc).replace(
        day=1, hour=0, minute=0, second=0, microsecond=0,
    )
    ai_breakdown = await db.execute(
        select(
            AITokenUsage.feature,
            func.sum(AITokenUsage.total_tokens).label("tokens"),
            func.sum(AITokenUsage.prompt_tokens).label("prompt"),
            func.sum(AITokenUsage.completion_tokens).label("completion"),
            func.count(AITokenUsage.id).label("requests"),
        )
        .where(
            AITokenUsage.tenant_id == tenant.id,
            AITokenUsage.created_at >= month_start,
        )
        .group_by(AITokenUsage.feature),
    )
    feature_rows = ai_breakdown.all()
    feature_map = {}
    total_ai_requests = 0
    for row in feature_rows:
        feature_map[row.feature] = {
            "tokens": row.tokens or 0,
            "prompt": row.prompt or 0,
            "completion": row.completion or 0,
            "requests": row.requests or 0,
        }
        total_ai_requests += row.requests or 0

    storage_limit, ai_limit = _contracted_limits(tenant)
    used_storage_bytes = tenant.current_storage_bytes or 0

    return {
        "storage": {
            "allocated_gb": storage_limit,
            "used_gb": round(used_storage_bytes / (1024**3), 2),
            "used_bytes": used_storage_bytes,
            "files_count": files_count,
            "datasets_count": datasets_count,
            "reports_count": reports_count,
        },
        "ai_processing": {
            "monthly_quota_tokens": ai_limit,
            "used_tokens": entitlements.ai_tokens_used_this_month(tenant),
            "total_requests": total_ai_requests,
            "features_breakdown": feature_map,
        },
    }


@router.get("/costs", summary="Get real-time itemized cost calculation")
async def get_cost_breakdown(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Calculates real-time rental statement, overages, and period estimates."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    contract = await _get_or_create_tenant_contract(tenant, db)

    base_monthly = contract.base_price_monthly

    # Calculate storage overage if applicable
    used_bytes = tenant.current_storage_bytes or 0
    used_gb = used_bytes / (1024**3)
    max_gb, max_tokens = _contracted_limits(tenant)
    storage_overage_gb = 0.0 if max_gb is None else max(0.0, used_gb - max_gb)
    storage_overage_fee = round(storage_overage_gb * 0.15, 2)  # $0.15 per extra GB

    # Calculate AI overage if applicable
    used_tokens = entitlements.ai_tokens_used_this_month(tenant)
    ai_overage_tokens = 0 if max_tokens is None else max(0, used_tokens - max_tokens)
    ai_overage_fee = round(
        (ai_overage_tokens / 1_000_000) * 15.0, 2,
    )  # $15 per 1M tokens overage

    subtotal = base_monthly + storage_overage_fee + ai_overage_fee
    discount = 0.0
    tax = 0.0
    total_due = subtotal - discount + tax

    # Determine next due date
    start_date = contract.start_date
    renewal_date = contract.renewal_date or (
        datetime.now(timezone.utc) + timedelta(days=30)
    )

    return {
        "currency": contract.currency,
        "billing_cycle": contract.billing_cycle,
        "base_rental_fee": base_monthly,
        "storage_allocation_gb": max_gb,
        "storage_used_gb": round(used_gb, 2),
        "storage_overage_gb": round(storage_overage_gb, 2),
        "storage_overage_fee": storage_overage_fee,
        "ai_token_allocation": max_tokens,
        "ai_tokens_used": used_tokens,
        "ai_overage_tokens": ai_overage_tokens,
        "ai_overage_fee": ai_overage_fee,
        "subtotal": subtotal,
        "discount": discount,
        "tax": tax,
        "total_due": total_due,
        "billing_period_start": start_date,
        "billing_period_end": renewal_date,
        "payment_status": "active",
        "payment_terms": contract.payment_terms,
    }


@router.get("/usage", summary="Get resource usage meters for the organization")
async def get_usage(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns the meters for usage."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    usage_map = await entitlements.get_usage(tenant, db)
    limits = entitlements.get_plan_limits(tenant.plan)

    def _format_meter(used: float, limit: float | None):
        pct = (used / limit * 100) if limit and limit > 0 else 0
        if pct >= 100:
            state = "limit"
        elif pct >= 95:
            state = "critical"
        elif pct >= 85:
            state = "high"
        elif pct >= 70:
            state = "warning"
        else:
            state = "normal"

        return {
            "used": used,
            "limit": limit,
            "pct": round(pct, 1),
            "remaining": (limit - used) if limit else None,
            "warningState": state,
        }

    return {
        "members": _format_meter(usage_map.users, limits.users),
        "storage": _format_meter(usage_map.storage_gb, limits.storage_gb),
        "aiTokens": _format_meter(usage_map.ai_tokens, limits.ai_tokens),
        "datasets": _format_meter(usage_map.datasets, limits.datasets),
        "reports": _format_meter(usage_map.reports, limits.reports),
        "dashboards": _format_meter(usage_map.dashboards, limits.dashboards),
    }


@router.get(
    "/resource-requests", summary="Get list of tenant resource expansion requests",
)
async def get_resource_requests(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """List all infrastructure and capacity requests submitted by this tenant."""
    results = await db.execute(
        select(ResourceRequest)
        .where(ResourceRequest.tenant_id == current_user.tenant_id)
        .order_by(ResourceRequest.created_at.desc()),
    )
    requests = results.scalars().all()

    return [
        {
            "id": str(r.id),
            "resource_type": r.resource_type,
            "requested_capacity": r.requested_capacity,
            "current_capacity": r.current_capacity,
            "business_reason": r.business_reason,
            "status": r.status,
            "approved_capacity": r.approved_capacity,
            "admin_notes": r.admin_notes,
            "created_at": r.created_at,
            "updated_at": r.updated_at,
            "completed_at": r.completed_at,
        }
        for r in requests
    ]


@router.post("/resource-requests", summary="Submit a new resource capacity request")
async def submit_resource_request(
    payload: CreateResourceRequestPayload,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Create a new infrastructure capacity request for admin/support provisioning."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    new_request = ResourceRequest(
        tenant_id=tenant.id,
        user_id=current_user.id,
        resource_type=payload.resource_type,
        requested_capacity=payload.requested_capacity,
        current_capacity=payload.current_capacity,
        business_reason=payload.business_reason,
        status=ResourceRequestStatus.submitted.value,
    )
    db.add(new_request)

    # Record billing activity
    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="resource_request_submitted",
        description=f"Requested {payload.resource_type} expansion: {payload.requested_capacity}",
        metadata_json={
            "resource_type": payload.resource_type,
            "requested_capacity": payload.requested_capacity,
            "reason": payload.business_reason,
        },
        actor_id=current_user.id,
    )
    db.add(activity)
    await NotificationService.tell_platform_owner(
        db, f"{tenant.name} asked for more {payload.resource_type.replace('_', ' ')}", f"Requested: {payload.requested_capacity}. {payload.business_reason}",
        action_url="/owner/dashboard/subscriptions?tab=requests", priority="High",
    )
    await db.commit()
    await db.refresh(new_request)

    return {
        "id": str(new_request.id),
        "resource_type": new_request.resource_type,
        "requested_capacity": new_request.requested_capacity,
        "status": new_request.status,
        "created_at": new_request.created_at,
        "message": "Resource request submitted successfully. Our engineering team is reviewing your allocation.",
    }


@router.get("/invoices", summary="Get paginated invoices")
async def get_invoices(
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    offset = (page - 1) * limit

    total = await db.scalar(
        select(func.count(Invoice.id)).where(
            Invoice.tenant_id == current_user.tenant_id,
        ),
    ) or 0

    result = await db.execute(
        select(Invoice)
        .where(Invoice.tenant_id == current_user.tenant_id)
        .order_by(Invoice.created_at.desc())
        .offset(offset)
        .limit(limit),
    )
    invoices = result.scalars().all()

    STATUS_MAP = {
        "paid": "paid",
        "pending": "open",
        "failed": "uncollectible",
        "refunded": "void",
        "draft": "draft",
    }

    return {
        "items": [
            {
                "id": str(i.id),
                "stripeInvoiceId": i.stripe_invoice_id,
                "amount": i.amount,
                "currency": i.currency,
                "status": STATUS_MAP.get(i.status.value, i.status.value),
                "periodStart": i.period_start,
                "periodEnd": i.period_end,
                "invoiceDate": i.invoice_date or i.created_at,
            }
            for i in invoices
        ],
        "total": total,
        "page": page,
        "pages": (total + limit - 1) // limit if total > 0 else 1,
    }


@router.get("/invoices/{invoice_id}", summary="Get single invoice details")
async def get_single_invoice(
    invoice_id: uuid.UUID,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    invoice = await db.scalar(
        select(Invoice).where(
            Invoice.id == invoice_id, Invoice.tenant_id == current_user.tenant_id,
        ),
    )
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    return {
        "id": str(invoice.id),
        "stripeInvoiceId": invoice.stripe_invoice_id,
        "amount": invoice.amount,
        "currency": invoice.currency,
        "status": invoice.status.value,
        "pdfUrl": invoice.pdf_url,
    }


@router.post(
    "/invoices/{invoice_id}/pay",
    summary="Create checkout session to pay single invoice",
)
async def pay_single_invoice(
    invoice_id: uuid.UUID,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    """Initiates a Stripe Checkout session to settle an outstanding invoice."""
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    invoice = await db.scalar(
        select(Invoice).where(
            Invoice.id == invoice_id, Invoice.tenant_id == current_user.tenant_id,
        ),
    )
    if not tenant or not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    if invoice.status == InvoiceStatus.paid:
        raise HTTPException(
            status_code=400, detail="This invoice has already been paid.",
        )

    checkout_url = await billing_service.create_invoice_checkout_session(
        tenant=tenant, user_email=current_user.email, invoice=invoice,
    )
    return {"checkout_url": checkout_url}


@router.get("/payments", summary="Get paginated billing activity")
async def get_payments(
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    offset = (page - 1) * limit

    total = await db.scalar(
        select(func.count(BillingActivity.id)).where(
            BillingActivity.tenant_id == current_user.tenant_id,
        ),
    ) or 0

    result = await db.execute(
        select(BillingActivity)
        .where(BillingActivity.tenant_id == current_user.tenant_id)
        .order_by(BillingActivity.created_at.desc())
        .offset(offset)
        .limit(limit),
    )
    activities = result.scalars().all()

    return {
        "items": [
            {
                "id": str(a.id),
                "eventType": a.event_type,
                "description": a.description,
                "metadata": a.metadata_json,
                "createdAt": a.created_at,
            }
            for a in activities
        ],
        "total": total,
        "page": page,
        "pages": (total + limit - 1) // limit if total > 0 else 1,
    }


@router.get("/plans", summary="Get plan catalog")
async def get_plans(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    current_plan = (
        tenant.plan.value if isinstance(tenant.plan, PlanType) else str(tenant.plan)
    )

    return {
        "currentPlan": current_plan,
        "plans": [
            {
                "id": "enterprise",
                "name": "Company license",
                "description": "One price for the whole company, not per user.",
                "price": 12500,  # Annual rate per month
                "price_monthly": 15000,  # Monthly contract rate
                "billing": "$150,000 billed once a year (saves $30,000)",
                "billing_monthly": "$15,000 billed every month",
                "features": [
                    "Unlimited users",
                    "Datasets, dashboards and reports",
                    "AI Copilot and AI Excel workbooks",
                    "Excel add-in",
                    "Scheduled reports by email",
                    "Your own web address",
                    "Your own database on request",
                    "Nightly backups",
                ],
                "limits": {"users": None, "ai_tokens": None, "storage_gb": None},
                "highlighted": True,
            },
            {
                "id": "custom",
                "name": "Group license",
                "description": "For holding companies and software firms that run Data Insight for several companies.",
                "price": None,
                "price_monthly": None,
                "billing": "Priced by how many companies you bring",
                "billing_monthly": "Contact sales for pricing",
                "features": [
                    "Everything in the Company license",
                    "Several companies at once",
                    "Each company gets its own team, data and roles",
                ],
                "limits": {"users": None, "ai_tokens": None, "storage_gb": None},
                "highlighted": False,
            },
        ],
    }


@router.post(
    "/portal", response_model=PortalResponse, summary="Get customer portal URL",
)
async def create_portal(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    tenant = found(
        await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id)), "Organization",
    )
    try:
        url = await billing_service.get_customer_portal_url(tenant, current_user.email)
    except stripe.StripeError:
        raise HTTPException(status_code=502, detail="The payment provider could not open the billing portal. Please try again.")

    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="portal_opened",
        description="User accessed the billing portal.",
        actor_id=current_user.id,
    )
    db.add(activity)
    await db.commit()

    return {"portal_url": url}


@router.post("/checkout", response_model=CheckoutResponse, summary="Get checkout URL")
async def create_checkout(
    body: CheckoutRequest,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    tenant = found(
        await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id)), "Organization",
    )
    try:
        url = await billing_service.create_checkout_session(
            tenant, current_user.email, body.plan,
        )

        activity = BillingActivity(
            tenant_id=tenant.id,
            event_type="checkout_started",
            description=f"User started checkout for {body.plan} plan.",
            metadata_json={"plan": body.plan},
            actor_id=current_user.id,
        )
        db.add(activity)
        await db.commit()

        return {"checkout_url": url}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except stripe.StripeError:
        raise HTTPException(status_code=502, detail="The payment provider could not start checkout. Please try again.")


@router.post("/plan-inquiry", summary="Ask about another plan")
async def ask_about_plan(
    body: PlanInquiry,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    message = body.message.strip()
    db.add(
        BillingActivity(
            tenant_id=current_user.tenant_id,
            event_type="plan_inquiry",
            description=f"{current_user.email} asked about another plan. {message}".strip(),
            metadata_json={"message": message},
            actor_id=current_user.id,
        ),
    )
    await NotificationService.tell_platform_owner(
        db, "Question about a plan", f"{current_user.email}: {message or 'No message'}",
        action_url="/owner/dashboard/subscriptions?tab=activity", priority="Medium",
    )
    await db.commit()
    return {"status": "received"}


@router.post("/cancel", summary="Cancel subscription")
async def cancel_subscription(
    body: CancelRequest,
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="cancel_requested",
        description=f"User requested subscription cancellation. Reason: {body.reason}",
        metadata_json={"reason": body.reason},
        actor_id=current_user.id,
    )
    db.add(activity)
    await NotificationService.tell_platform_owner(
        db, f"{tenant.name} asked to cancel", f"Reason: {body.reason}",
        action_url="/owner/dashboard/subscriptions?tab=activity", priority="High",
    )
    await db.commit()

    return {"status": "cancellation_requested"}


@router.post("/reactivate", summary="Reactivate canceled subscription")
async def reactivate_subscription(
    current_user: User = Depends(get_current_org_admin),
    db: AsyncSession = Depends(get_db),
):
    tenant = await db.scalar(select(Tenant).where(Tenant.id == current_user.tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    activity = BillingActivity(
        tenant_id=tenant.id,
        event_type="reactivation_requested",
        description="User requested subscription reactivation.",
        actor_id=current_user.id,
    )
    db.add(activity)
    await NotificationService.tell_platform_owner(
        db, f"{tenant.name} asked to continue the subscription", f"Asked by {current_user.email}.",
        action_url="/owner/dashboard/subscriptions?tab=activity", priority="High",
    )
    await db.commit()

    return {"status": "reactivation_requested"}
