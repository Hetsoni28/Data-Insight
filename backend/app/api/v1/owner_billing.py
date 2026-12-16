import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from loguru import logger
from pydantic import BaseModel
from sqlalchemy import desc, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.core.tenant_cache import clear_tenant_cache
from app.models.ai_token_usage import AITokenUsage
from app.models.billing_activity import BillingActivity
from app.models.invoice import Invoice, InvoiceStatus
from app.models.operating_expense import OperatingExpense
from app.models.storage import StorageFile
from app.models.tenant import PlanType, Tenant
from app.models.user import User
from app.services.billing import cancel_stripe_subscription
from app.services.entitlements import apply_plan
from app.services.tenant import TenantService

router = APIRouter()


async def require_owner(current_user: User = Depends(get_current_user)) -> User:
    if getattr(current_user, "role", "") != "owner" and not getattr(
        current_user, "is_owner", False,
    ):
        raise HTTPException(status_code=403, detail="Not authorized")
    return current_user


@router.get("/kpis")
async def get_kpis(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Get high-level revenue and subscription KPIs."""
    # Active subscriptions
    active_subs_count = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0
    )

    trial_subs_count = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.plan == PlanType.starter, Tenant.is_active == True,
            ),
        )
        or 0
    )

    # Calculate MRR (sum of all tenant MRRs where active)
    total_mrr = (
        await db.scalar(
            select(func.sum(Tenant.mrr)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0.0
    )

    arr = total_mrr * 12

    # Revenue data
    total_revenue = (
        await db.scalar(
            select(func.sum(Invoice.amount)).where(Invoice.status == InvoiceStatus.paid),
        )
        or 0.0
    )

    failed_payments = (
        await db.scalar(
            select(func.sum(Invoice.amount)).where(
                Invoice.status == InvoiceStatus.failed,
            ),
        )
        or 0.0
    )

    # Advanced KPIs
    arpu = (total_mrr / active_subs_count) if active_subs_count else 0.0
    # Calculate churn: tenants that became inactive in the last 30 days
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
    total_start_count = max(active_subs_count + cancelled_count, 1)
    churn_rate = round((cancelled_count / total_start_count) * 100, 2)
    ltv = (arpu / (churn_rate / 100)) if churn_rate > 0 else 0.0

    # Real Profitability based on costs
    # Total Operating Expenses
    total_operating_cost = (
        await db.scalar(select(func.sum(OperatingExpense.amount))) or 0.0
    )

    # Total AI Costs
    total_ai_cost = await db.scalar(select(func.sum(AITokenUsage.cost_usd))) or 0.0

    # Calculate real profits based on historical revenue vs costs
    # Using total_revenue as the basis for gross profit calculation
    gross_profit = total_revenue - total_ai_cost
    operating_profit = gross_profit - total_operating_cost
    net_profit = operating_profit  # Assuming no tax logic yet

    # We don't have line items in Invoices yet, so these return 0 for now
    ai_revenue = 0.0
    storage_revenue = 0.0
    api_revenue = 0.0

    # Real Sparklines: Last 7 months revenue
    now = datetime.now(timezone.utc)
    start_date = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    for _ in range(6):
        start_date = (start_date - timedelta(days=1)).replace(day=1)

    sparkline_stmt = (
        select(
            func.date_trunc("month", Invoice.invoice_date).label("month"),
            func.sum(Invoice.amount).label("total"),
        )
        .where(Invoice.status == InvoiceStatus.paid, Invoice.invoice_date >= start_date)
        .group_by(text("1"))
    )
    sparkline_result = (await db.execute(sparkline_stmt)).all()
    sparkline_by_month = {}
    for row in sparkline_result:
        dt = (
            row.month
            if not isinstance(row.month, str)
            else datetime.fromisoformat(row.month)
        )
        sparkline_by_month[dt.strftime("%Y-%m")] = float(row.total or 0.0)

    sparkline_revenue = []
    current_month = start_date
    for i in range(7):
        key = current_month.strftime("%Y-%m")
        sparkline_revenue.append(sparkline_by_month.get(key, 0.0))
        current_month = (current_month + timedelta(days=32)).replace(day=1)

    # ── Growth % fields ──────────────────────────────────────────────────────
    # Reuse sparkline_by_month (already fetched) — zero extra DB queries.
    # Compare this calendar month's paid invoice revenue vs the prior month.
    # MRR and ARR share the same % because ARR = MRR × 12 (scalar multiple).
    this_month_key = now.strftime("%Y-%m")
    prior_month_key = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")

    this_month_rev = sparkline_by_month.get(this_month_key, 0.0)
    prior_month_rev = sparkline_by_month.get(prior_month_key, 0.0)

    if prior_month_rev > 0:
        revenue_growth_pct = round((this_month_rev - prior_month_rev) / prior_month_rev * 100, 2)
        mrr_growth_pct = revenue_growth_pct   # MRR proxy via invoice revenue
        arr_growth_pct = revenue_growth_pct   # ARR = MRR × 12 → same % change
    else:
        # No prior month data yet — return None so frontend shows "—" not "∞"
        revenue_growth_pct = None
        mrr_growth_pct = None
        arr_growth_pct = None

    return {
        "mrr": total_mrr,
        "arr": arr,
        "total_revenue": total_revenue,
        "active_subscriptions": active_subs_count,
        "trial_subscriptions": trial_subs_count,
        "failed_payments": failed_payments,
        "arpu": arpu,
        "ltv": ltv,
        "churn_rate": churn_rate,
        "gross_profit": gross_profit,
        "net_profit": net_profit,
        "operating_profit": operating_profit,
        "ai_revenue": ai_revenue,
        "storage_revenue": storage_revenue,
        "api_revenue": api_revenue,
        "sparkline_revenue": sparkline_revenue,
        # Month-over-month growth percentages (None when no prior month data)
        "mrr_growth_pct": mrr_growth_pct,
        "arr_growth_pct": arr_growth_pct,
        "revenue_growth_pct": revenue_growth_pct,
    }


@router.get("/revenue-trends")
async def get_revenue_trends(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Get revenue charts and plan distribution."""
    # Group by plan
    plan_dist = (
        await db.execute(
            select(Tenant.plan, func.count(Tenant.id), func.sum(Tenant.mrr))
            .where(Tenant.is_active == True, Tenant.is_deleted == False)
            .group_by(Tenant.plan),
        )
    ).all()

    distribution = []
    for plan, count, revenue in plan_dist:
        distribution.append(
            {"plan": plan.title(), "count": count, "revenue": float(revenue or 0)},
        )

    # Group revenue by month for the last 6 months (simplification)
    now = datetime.now(timezone.utc)
    start_date = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    for _ in range(5):
        start_date = (start_date - timedelta(days=1)).replace(day=1)

    rev_stmt = (
        select(
            func.date_trunc("month", Invoice.invoice_date).label("month"),
            func.sum(Invoice.amount).label("total"),
        )
        .where(Invoice.status == InvoiceStatus.paid, Invoice.invoice_date >= start_date)
        .group_by(text("1"))
    )
    rev_result = (await db.execute(rev_stmt)).all()
    rev_by_month = {}
    for row in rev_result:
        dt = (
            row.month
            if not isinstance(row.month, str)
            else datetime.fromisoformat(row.month)
        )
        rev_by_month[dt.strftime("%Y-%m")] = float(row.total or 0.0)

    months = []
    current_month = start_date
    for i in range(6):
        key = current_month.strftime("%Y-%m")
        months.append(
            {
                "name": current_month.strftime("%b"),
                "revenue": rev_by_month.get(key, 0.0),
            },
        )
        current_month = (current_month + timedelta(days=32)).replace(day=1)

    return {"revenue_history": months, "plan_distribution": distribution}


@router.get("/organizations")
async def get_subscription_organizations(
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_owner),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
) -> Any:
    """Advanced subscription table data."""
    tenants = (
        (
            await db.execute(
                select(Tenant)
                .where(Tenant.is_deleted == False)
                .order_by(desc(Tenant.created_at))
                .offset(skip)
                .limit(limit),
            )
        )
        .scalars()
        .all()
    )

    result = []
    for t in tenants:
        # Get real user count
        user_count = (
            await db.scalar(select(func.count(User.id)).where(User.tenant_id == t.id))
            or 0
        )

        # Get real storage used (bytes to GB)
        storage_bytes = (
            await db.scalar(
                select(func.sum(StorageFile.file_size_bytes)).where(
                    StorageFile.tenant_id == t.id,
                ),
            )
            or 0
        )
        storage_gb = storage_bytes / (1024**3)

        result.append(
            {
                "id": t.id,
                "name": t.name,
                "plan": t.plan,
                "billing_cycle": t.billing_cycle,
                "mrr": float(t.mrr),
                "status": "Active" if t.is_active else "Suspended",
                "users": user_count,
                "storage_used": round(storage_gb, 2),
                "created_at": t.created_at.isoformat(),
            },
        )
    return {"data": result}


@router.get("/invoices")
async def get_invoices(
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_owner),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    tenant_id: str | None = Query(None, description="Filter invoices by tenant UUID"),
) -> Any:
    """Fetch global invoices, optionally filtered by tenant_id."""
    query = (
        select(Invoice, Tenant.name.label("tenant_name"))
        .join(Tenant, Invoice.tenant_id == Tenant.id)
        .order_by(desc(Invoice.invoice_date))
    )

    if tenant_id:
        from uuid import UUID as PyUUID

        try:
            query = query.where(Invoice.tenant_id == PyUUID(tenant_id))
        except ValueError:
            pass  # invalid UUID — ignore filter gracefully

    invoices = (await db.execute(query.offset(skip).limit(limit))).all()

    result = []
    for inv, tenant_name in invoices:
        result.append(
            {
                "id": str(inv.id),
                "tenant_name": tenant_name,
                "amount": float(inv.amount),
                "currency": inv.currency,
                "status": inv.status.value,
                "date": inv.invoice_date.isoformat(),
            },
        )

    return {"data": result}


@router.post("/{tenant_id}/toggle-status")
async def toggle_subscription_status(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_owner),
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
        description=f"Subscription {'activated' if tenant.is_active else 'suspended'} by Platform Owner",
        metadata_json={"is_active": tenant.is_active},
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
    current_user: Any = Depends(require_owner),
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
            description=f"Plan changed from {previous} to {tenant.plan} by Platform Owner",
            metadata_json={"from": previous, "to": tenant.plan},
        ),
    )
    await db.commit()
    await clear_tenant_cache(tenant.id, tenant.slug)
    return {"status": "success", "plan": tenant.plan}


@router.post("/{tenant_id}/cancel")
async def cancel_subscription(
    tenant_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_owner),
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
        description="Subscription canceled by Platform Owner",
        metadata_json={
            "reason": "owner_forced_cancellation",
            "stripe_cancelled": stripe_cancelled,
        },
    )
    db.add(activity)
    await db.commit()

    return {"status": "success", "stripe_cancelled": stripe_cancelled}


# ─── SECURE PROVISIONING ENDPOINTS ───────────────────────────────────────────
# The raw DB URL is NEVER returned to the client — only provisioning status.
# All URLs are AES-256 Fernet encrypted before writing to the database.

import re

from pydantic import BaseModel as PydanticModel
from pydantic import field_validator


class ProvisionRequest(PydanticModel):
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
        ),
    )


@router.post("/{tenant_id}/provision")
async def provision_dedicated_db(
    tenant_id: uuid.UUID,
    payload: ProvisionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_owner),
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
    current_user: Any = Depends(require_owner),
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
    current_user: Any = Depends(require_owner),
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
    current_user: Any = Depends(require_owner),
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
    current_user: Any = Depends(require_owner),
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


@router.get("/analytics/ai-costs")
async def get_ai_costs(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Real AI provider costs dynamically calculated from token usage."""
    # Group costs by model
    costs = (
        await db.execute(
            select(AITokenUsage.model, func.sum(AITokenUsage.cost_usd)).group_by(
                AITokenUsage.model,
            ),
        )
    ).all()

    total_cost = sum([float(c[1] or 0) for c in costs])

    total_mrr = (
        await db.scalar(
            select(func.sum(Tenant.mrr)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0.0
    )

    providers = []
    colors = ["#10a37f", "#d97757", "#4285f4", "#8b5cf6"]
    for i, (model, cost) in enumerate(costs):
        c = float(cost or 0)
        providers.append(
            {
                "name": model,
                "cost": c,
                "percentage": (c / total_cost * 100) if total_cost > 0 else 0,
                "color": colors[i % len(colors)],
            },
        )

    return {
        "total_estimated_cost": total_cost,
        "margin": 100 - ((total_cost / total_mrr) * 100) if total_mrr > 0 else 100,
        "providers": sorted(providers, key=lambda x: x["cost"], reverse=True),
    }


@router.get("/analytics/forecast")
async def get_revenue_forecast(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Generate a revenue forecast based on historical Invoice data trend."""
    total_mrr = (
        await db.scalar(
            select(func.sum(Tenant.mrr)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0.0
    )

    # Calculate historical average growth rate from the last 6 months of invoices
    now = datetime.now(timezone.utc)
    historical_months = []

    # We'll calculate total revenue for the 6 previous months
    for i in range(6, 0, -1):
        month_start = (now.replace(day=1) - timedelta(days=i * 30)).replace(
            day=1, hour=0, minute=0, second=0, microsecond=0,
        )
        next_month_start = (month_start + timedelta(days=32)).replace(day=1)
        month_rev = (
            await db.scalar(
                select(func.sum(Invoice.amount)).where(
                    Invoice.status == InvoiceStatus.paid,
                    Invoice.invoice_date >= month_start,
                    Invoice.invoice_date < next_month_start,
                ),
            )
            or 0.0
        )
        historical_months.append(float(month_rev))

    growth_rates = []
    for i in range(1, len(historical_months)):
        prev = historical_months[i - 1]
        curr = historical_months[i]
        if prev > 0:
            growth_rates.append((curr - prev) / prev)

    avg_growth_rate = sum(growth_rates) / len(growth_rates) if growth_rates else 0.0
    # Bound the growth rate to reasonable limits for forecasting (-10% to +20% max)
    avg_growth_rate = max(-0.1, min(0.2, avg_growth_rate))

    forecast = []
    current_forecast = float(total_mrr)

    current_month = now.replace(day=1)
    for i in range(1, 7):
        current_month = (current_month + timedelta(days=32)).replace(day=1)
        current_forecast = current_forecast * (1 + avg_growth_rate)

        forecast.append(
            {
                "name": current_month.strftime("%b"),
                "expected": current_forecast,
                "best_case": current_forecast * 1.05,
                "worst_case": current_forecast * 0.95,
            },
        )

    return {"forecast": forecast}


@router.get("/analytics/health")
async def get_financial_health(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Platform financial health: an overall score and the facts behind it."""
    active_subs = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0
    )
    total_mrr = (
        await db.scalar(
            select(func.sum(Tenant.mrr)).where(
                Tenant.is_active == True, Tenant.is_deleted == False,
            ),
        )
        or 0.0
    )

    since = datetime.now(timezone.utc) - timedelta(days=30)
    paying_orgs = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.is_active == True, Tenant.is_deleted == False, Tenant.mrr > 0,
            ),
        )
        or 0
    )
    new_orgs = (
        await db.scalar(
            select(func.count(Tenant.id)).where(
                Tenant.created_at >= since, Tenant.is_deleted == False,
            ),
        )
        or 0
    )
    revenue_30d = (
        await db.scalar(
            select(func.sum(Invoice.amount)).where(
                Invoice.status == InvoiceStatus.paid, Invoice.invoice_date >= since,
            ),
        )
        or 0.0
    )
    ai_cost_30d = (
        await db.scalar(
            select(func.sum(AITokenUsage.cost_usd)).where(
                AITokenUsage.created_at >= since,
            ),
        )
        or 0.0
    )

    # Simple real rules
    score = 100
    status = "Excellent"
    if active_subs == 0:
        score = 0
        status = "Critical (No Users)"
    elif active_subs < 5:
        score -= 20
        status = "Needs Attention"
    if total_mrr < 1000:
        score -= 10
        if score < 80:
            status = "Needs Attention"

    return {
        "score": max(0, min(100, score)),
        "status": status,
        "metrics": {
            "active_organizations": active_subs,
            "paying_organizations": paying_orgs,
            "new_organizations_30d": new_orgs,
            "mrr": round(total_mrr, 2),
            "revenue_30d": round(revenue_30d, 2),
            "ai_cost_30d": round(ai_cost_30d, 2),
        },
    }


@router.get("/activity")
async def get_global_billing_activity(
    db: AsyncSession = Depends(get_db), current_user: Any = Depends(require_owner),
) -> Any:
    """Fetch recent global billing events."""
    activities = (
        await db.execute(
            select(BillingActivity, Tenant.name)
            .join(Tenant, BillingActivity.tenant_id == Tenant.id)
            .order_by(desc(BillingActivity.created_at))
            .limit(10),
        )
    ).all()

    result = []
    for act, tenant_name in activities:
        result.append(
            {
                "id": act.id,
                "tenant": tenant_name,
                "type": act.event_type,
                "description": act.description,
                "date": act.created_at.isoformat(),
            },
        )

    return {"data": result}
