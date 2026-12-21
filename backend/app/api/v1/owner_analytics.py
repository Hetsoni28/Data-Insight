"""Numbers about the whole platform, for the owner. Everything here is counted."""

import json
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from loguru import logger
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.db.router import sum_everywhere
from app.models.ai_token_usage import AITokenUsage
from app.models.billing_activity import BillingActivity
from app.models.dataset import Dataset
from app.models.invoice import Invoice, InvoiceStatus
from app.models.lead import Lead, LeadStatus
from app.models.report import Report
from app.models.resource_request import ResourceRequest, ResourceRequestStatus
from app.models.storage import StorageBackup
from app.models.support import (
    PlatformIncident,
    SupportTicket,
    TicketPriority,
    TicketStatus,
)
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from app.models.webhook import Webhook
from app.models.webhook_delivery import WebhookDeliveryLog
from app.services.ai.router import LLMRouter
from app.services.platform_stats import (
    iso,
    last_months,
    per_day,
    per_month,
    percent_change,
    utc_now,
)

router = APIRouter()

EXISTS = Tenant.is_deleted == False
ACTIVE = Tenant.is_active == True
PAID = Invoice.status == InvoiceStatus.paid
PERIOD = timedelta(days=30)


async def _two_periods(db: AsyncSession, value, column, *where, everywhere: bool = False):
    """The value for the last 30 days, and its change against the 30 days before."""
    now = utc_now()

    async def total(start, end) -> float:
        statement = select(value).where(column >= start, column < end, *where)
        if everywhere:
            return await sum_everywhere(db, statement)
        return float(await db.scalar(statement) or 0)

    current = await total(now - PERIOD, now + timedelta(days=1))
    return current, percent_change(current, await total(now - 2 * PERIOD, now - PERIOD))


@router.get("/overview")
async def get_overview(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
):
    """The main totals, and the last 30 days compared with the 30 days before."""
    since = utc_now() - PERIOD

    organizations, active, paying, mrr = (
        await db.execute(
            select(
                func.count(Tenant.id),
                func.sum(case((ACTIVE, 1), else_=0)),
                func.sum(case((ACTIVE & (Tenant.mrr > 0), 1), else_=0)),
                func.sum(case((ACTIVE, Tenant.mrr), else_=0.0)),
            ).where(EXISTS),
        )
    ).one()
    users = await db.scalar(select(func.count(User.id)).where(User.is_active == True)) or 0
    signed_in = (
        await db.scalar(
            select(func.count(func.distinct(UserSession.user_id))).where(
                UserSession.last_active_at >= since,
            ),
        )
        or 0
    )
    orgs_using_ai = (
        await db.scalar(
            select(func.count(func.distinct(AITokenUsage.tenant_id))).where(
                AITokenUsage.created_at >= since,
            ),
        )
        or 0
    )

    new_orgs, orgs_change = await _two_periods(
        db, func.count(Tenant.id), Tenant.created_at, EXISTS,
    )
    new_users, users_change = await _two_periods(db, func.count(User.id), User.created_at)
    collected, collected_change = await _two_periods(
        db, func.sum(Invoice.amount), Invoice.invoice_date, PAID,
    )
    requests, requests_change = await _two_periods(
        db, func.count(AITokenUsage.id), AITokenUsage.created_at,
    )
    datasets_kept, reports_kept = Dataset.is_deleted == False, Report.is_deleted == False
    new_datasets, datasets_change = await _two_periods(
        db, func.count(Dataset.id), Dataset.created_at, datasets_kept, everywhere=True,
    )
    new_reports, reports_change = await _two_periods(
        db, func.count(Report.id), Report.created_at, reports_kept, everywhere=True,
    )

    mrr = float(mrr or 0)
    return {
        "organizations": {
            "total": organizations,
            "active": int(active or 0),
            "suspended": organizations - int(active or 0),
            "new_30d": int(new_orgs),
            "change": orgs_change,
        },
        "users": {
            "total": users,
            "signed_in_30d": signed_in,
            "new_30d": int(new_users),
            "change": users_change,
        },
        "revenue": {
            "mrr": round(mrr, 2),
            "arr": round(mrr * 12, 2),
            "paying": int(paying or 0),
            "collected_30d": round(collected, 2),
            "change": collected_change,
        },
        "ai": {
            "requests_30d": int(requests),
            "organizations_30d": orgs_using_ai,
            "change": requests_change,
        },
        "content": {
            "datasets": await sum_everywhere(
                db, select(func.count(Dataset.id)).where(datasets_kept),
            ),
            "datasets_30d": int(new_datasets),
            "datasets_change": datasets_change,
            "reports": await sum_everywhere(
                db, select(func.count(Report.id)).where(reports_kept),
            ),
            "reports_30d": int(new_reports),
            "reports_change": reports_change,
        },
    }


@router.get("/daily")
async def get_daily_activity(
    days: int = Query(30, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
):
    """How many people signed in and how many AI requests were answered, per day."""
    sign_ins = await per_day(
        db, UserSession.created_at, days,
        {"people": func.count(func.distinct(UserSession.user_id))},
    )
    requests = await per_day(
        db, AITokenUsage.created_at, days, {"ai_requests": func.count(AITokenUsage.id)},
    )
    return {"data": [{**a, **b} for a, b in zip(sign_ins, requests, strict=True)]}


@router.get("/growth")
async def get_growth(
    months: int = Query(12, ge=3, le=24),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
):
    """Users, organizations and collected payments per calendar month."""
    starts = last_months(months)
    new_users = await per_month(db, User.created_at, months, func.count(User.id))
    new_orgs = await per_month(db, Tenant.created_at, months, func.count(Tenant.id), EXISTS)
    collected = await per_month(
        db, Invoice.invoice_date, months, func.sum(Invoice.amount), PAID,
    )
    users = await db.scalar(
        select(func.count(User.id)).where(User.created_at < starts[0]),
    ) or 0
    orgs = await db.scalar(
        select(func.count(Tenant.id)).where(Tenant.created_at < starts[0], EXISTS),
    ) or 0

    data = []
    for i, start in enumerate(starts):
        users += int(new_users[i])
        orgs += int(new_orgs[i])
        data.append(
            {
                "month": start.strftime("%Y-%m-%d"),
                "users": users,
                "new_users": int(new_users[i]),
                "organizations": orgs,
                "new_organizations": int(new_orgs[i]),
                "collected": round(collected[i], 2),
            },
        )
    return {"data": data}


@router.get("/forecast")
async def get_forecast(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
):
    """Collected payments of the last months, continued at their average growth."""
    starts = last_months(6)
    collected = await per_month(db, Invoice.invoice_date, 6, func.sum(Invoice.amount), PAID)
    # The running month is not complete yet, so it does not count
    complete = collected[:-1]
    changes = [
        (after - before) / before
        for before, after in zip(complete, complete[1:], strict=False)
        if before > 0
    ]
    if not changes:
        return {"data": [], "monthly_growth_percent": None}
    # One odd month must not make the forecast explode
    growth = max(-0.2, min(0.2, sum(changes) / len(changes)))

    data = [
        {"month": start.strftime("%Y-%m-%d"), "collected": round(amount, 2), "forecast": None}
        for start, amount in zip(starts, collected, strict=True)
    ]
    data[-2]["forecast"] = data[-2]["collected"]  # where the forecast line starts
    month, amount = starts[-1], complete[-1]
    for _month in range(6):
        amount *= 1 + growth
        key = month.strftime("%Y-%m-%d")
        if key == data[-1]["month"]:
            data[-1]["forecast"] = round(amount, 2)
        else:
            data.append({"month": key, "collected": None, "forecast": round(amount, 2)})
        month = (month + timedelta(days=32)).replace(day=1)
    return {"data": data, "monthly_growth_percent": round(growth * 100, 1)}


@router.get("/organizations")
async def get_organization_activity(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
):
    """Every organization with what its members did lately, the quiet ones included."""
    now = utc_now()
    people = {
        row.tenant_id: row
        for row in (
            await db.execute(
                select(User.tenant_id, func.count(User.id).label("users"))
                .where(User.is_active == True)
                .group_by(User.tenant_id),
            )
        ).all()
    }
    sessions = {
        row.tenant_id: row
        for row in (
            await db.execute(
                select(
                    User.tenant_id,
                    func.max(UserSession.last_active_at).label("last_active_at"),
                    func.count(
                        func.distinct(
                            case(
                                (
                                    UserSession.last_active_at >= now - timedelta(days=14),
                                    UserSession.user_id,
                                ),
                            ),
                        ),
                    ).label("active_14d"),
                )
                .join(User, UserSession.user_id == User.id)
                .group_by(User.tenant_id),
            )
        ).all()
    }
    ai_requests = dict(
        (
            await db.execute(
                select(AITokenUsage.tenant_id, func.count(AITokenUsage.id))
                .where(AITokenUsage.created_at >= now - PERIOD)
                .group_by(AITokenUsage.tenant_id),
            )
        ).tuples().all(),
    )
    tenants = (
        await db.scalars(select(Tenant).where(EXISTS).order_by(Tenant.mrr.desc(), Tenant.name))
    ).all()
    data = []
    for tenant in tenants:
        seen = sessions.get(tenant.id)
        data.append(
            {
                "id": str(tenant.id),
                "name": tenant.name,
                "plan": tenant.plan,
                "is_active": tenant.is_active,
                "mrr": round(tenant.mrr or 0, 2),
                "users": people[tenant.id].users if tenant.id in people else 0,
                "active_14d": seen.active_14d if seen else 0,
                "last_active_at": iso(seen.last_active_at) if seen else None,
                "ai_requests_30d": ai_requests.get(tenant.id, 0),
            },
        )
    return {"data": data}


@router.get("/attention")
async def get_needs_attention(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
):
    """Open problems and unanswered requests, the most serious first."""
    now = utc_now()
    items: list[dict] = []

    def add(key, severity, title, detail, page, at=None) -> None:
        items.append(
            {
                "id": key,
                "severity": severity,
                "title": title,
                "detail": detail,
                "href": f"/owner/dashboard/{page}",
                "created_at": iso(at),
            },
        )

    def plural(count: int, one: str, many: str) -> str:
        return f"{count} {one if count == 1 else many}"

    # A failed payment stays on the list until an invoice of the organization is paid
    invoices = (
        await db.execute(
            select(Invoice, Tenant.name)
            .join(Tenant, Invoice.tenant_id == Tenant.id)
            .where(
                EXISTS,
                Invoice.invoice_date >= now - timedelta(days=90),
                or_(
                    Invoice.status == InvoiceStatus.failed,
                    (Invoice.status == InvoiceStatus.pending) & (Invoice.due_date < now),
                ),
            )
            .order_by(Invoice.invoice_date.desc())
            .limit(10),
        )
    ).all()
    for invoice, name in invoices:
        failed = invoice.status == InvoiceStatus.failed
        add(
            f"invoice-{invoice.id}",
            "critical" if failed else "warning",
            f"{name}: payment failed" if failed else f"{name}: invoice is overdue",
            f"{invoice.currency} {invoice.amount:,.2f}",
            "revenue",
            invoice.invoice_date,
        )

    for incident in (
        await db.scalars(
            select(PlatformIncident)
            .where(PlatformIncident.status != "resolved")
            .order_by(PlatformIncident.created_at.desc()),
        )
    ).all():
        add(
            f"incident-{incident.id}",
            "critical" if incident.severity == "critical" else "warning",
            f"Open incident: {incident.title}",
            f"Status: {incident.status}",
            "support?tab=incidents",
            incident.created_at,
        )

    tickets = (
        await db.execute(
            select(SupportTicket, Tenant.name)
            .outerjoin(Tenant, SupportTicket.tenant_id == Tenant.id)
            .where(
                SupportTicket.status.in_([TicketStatus.OPEN, TicketStatus.IN_PROGRESS]),
                SupportTicket.priority.in_([TicketPriority.HIGH, TicketPriority.CRITICAL]),
            )
            .order_by(SupportTicket.created_at.desc())
            .limit(10),
        )
    ).all()
    for ticket, name in tickets:
        critical = ticket.priority == TicketPriority.CRITICAL
        add(
            f"ticket-{ticket.id}",
            "critical" if critical else "warning",
            f"{name or 'Unknown organization'}: {ticket.subject}",
            f"{'Critical' if critical else 'High priority'} support ticket",
            "support",
            ticket.created_at,
        )

    backups = (
        await db.execute(
            select(StorageBackup, Tenant.name)
            .outerjoin(Tenant, StorageBackup.tenant_id == Tenant.id)
            .where(
                StorageBackup.status == "failed",
                StorageBackup.started_at >= now - timedelta(days=7),
            )
            .order_by(StorageBackup.started_at.desc())
            .limit(5),
        )
    ).all()
    for backup, name in backups:
        add(
            f"backup-{backup.id}",
            "critical",
            f"{name or backup.name}: backup failed",
            (backup.error_message or "No reason was recorded")[:200],
            "storage?tab=backups",
            backup.started_at,
        )

    failing = (
        await db.execute(
            select(
                Webhook.id, Webhook.name, Tenant.name.label("organization"),
                func.count(WebhookDeliveryLog.id).label("total"),
                func.sum(case((WebhookDeliveryLog.success == False, 1), else_=0)).label("failed"),
            )
            .join(WebhookDeliveryLog, WebhookDeliveryLog.webhook_id == Webhook.id)
            .join(Tenant, Webhook.tenant_id == Tenant.id)
            .where(
                Webhook.is_active == True,
                WebhookDeliveryLog.executed_at >= now - timedelta(days=7),
            )
            .group_by(Webhook.id, Webhook.name, Tenant.name),
        )
    ).all()
    for row in failing:
        if row.failed * 2 > row.total:
            add(
                f"webhook-{row.id}",
                "warning",
                f"{row.organization}: webhook “{row.name}” is failing",
                f"{row.failed} of {plural(row.total, 'delivery', 'deliveries')} failed in 7 days",
                "integrations",
            )

    asked = (
        await db.execute(
            select(BillingActivity, Tenant.name)
            .join(Tenant, BillingActivity.tenant_id == Tenant.id)
            .where(
                EXISTS,
                BillingActivity.event_type.in_(
                    ["cancel_requested", "reactivation_requested", "plan_inquiry"],
                ),
                BillingActivity.created_at >= now - timedelta(days=30),
            )
            .order_by(BillingActivity.created_at.desc())
            .limit(10),
        )
    ).all()
    wording = {
        "cancel_requested": ("critical", "asked to cancel"),
        "reactivation_requested": ("warning", "asked to continue the subscription"),
        "plan_inquiry": ("info", "asked about a plan"),
    }
    for activity, name in asked:
        severity, text = wording[activity.event_type]
        add(
            f"request-{activity.id}", severity, f"{name} {text}",
            activity.description[:200], "subscriptions?tab=activity", activity.created_at,
        )

    open_requests = (
        await db.execute(
            select(ResourceRequest, Tenant.name)
            .join(Tenant, ResourceRequest.tenant_id == Tenant.id)
            .where(ResourceRequest.status == ResourceRequestStatus.submitted.value)
            .order_by(ResourceRequest.created_at.desc())
            .limit(10),
        )
    ).all()
    for request, name in open_requests:
        add(
            f"capacity-{request.id}",
            "warning",
            f"{name} asked for more {request.resource_type.replace('_', ' ')}",
            f"Requested: {request.requested_capacity}",
            "subscriptions?tab=requests",
            request.created_at,
        )

    for tenant in (await db.scalars(select(Tenant).where(EXISTS, ACTIVE))).all():
        used = (tenant.current_storage_bytes or 0) / 1024**3
        for label, amount, limit in (
            ("storage", used, tenant.max_storage_gb),
            ("monthly AI tokens", tenant.current_ai_tokens_used, tenant.max_ai_tokens_per_month),
        ):
            share = amount / limit * 100 if limit else 0
            if share >= 80:
                add(
                    f"limit-{label}-{tenant.id}",
                    "warning",
                    f"{tenant.name} used {share:.0f}% of its {label}",
                    "The organization is stopped at 100%.",
                    "organizations",
                )

    waiting, oldest = (
        await db.execute(
            select(func.count(Lead.id), func.min(Lead.created_at)).where(
                Lead.status == LeadStatus.new,
            ),
        )
    ).one()
    if waiting:
        add(
            "leads", "info",
            f"{plural(waiting, 'new lead is', 'new leads are')} waiting for a first contact",
            "The oldest one is listed first on the leads page.", "leads", oldest,
        )
    locked = (
        await db.scalar(select(func.count(User.id)).where(User.locked_until > now)) or 0
    )
    if locked:
        add(
            "locked", "warning",
            f"{plural(locked, 'account is', 'accounts are')} locked after wrong passwords",
            "Accounts unlock by themselves.", "security",
        )
    llm = LLMRouter()
    if not (llm.groq_provider.is_available() or llm.gemini_provider.is_available()):
        add(
            "ai", "critical", "No AI provider is set up",
            "Copilot, AI reports and AI workbooks do not work.", "ai-providers",
        )

    order = {"critical": 0, "warning": 1, "info": 2}
    items.sort(key=lambda item: item["created_at"] or "", reverse=True)
    items.sort(key=lambda item: order[item["severity"]])
    return {"data": items}


SUMMARY_PROMPT = """You write a short briefing for the owner of a B2B analytics software company.
Use only these numbers. Do not invent causes, numbers or events. If something is zero or
missing, say so plainly. "change" is the change in percent against the 30 days before;
null means there is no earlier data.

{numbers}

Return JSON with exactly these keys:
{{"summary": "2 to 4 plain sentences about what stands out",
"suggestions": ["up to 3 short, concrete next steps"]}}"""


@router.post("/summary")
async def write_summary(
    db: AsyncSession = Depends(get_db), user: User = Depends(require_owner),
):
    """An AI briefing about the numbers on the page. Only made when the owner asks for it."""
    overview = await get_overview(db, user)
    attention = (await get_needs_attention(db, user))["data"]
    numbers = json.dumps(
        {**overview, "needs_attention": [f"{i['title']} ({i['detail']})" for i in attention[:10]]},
        indent=1,
    )
    try:
        answer = await LLMRouter().generate(
            prompt=SUMMARY_PROMPT.format(numbers=numbers),
            task_type="quick_insight",
            temperature=0.2,
            max_tokens=700,
            json_mode=True,
        )
        written = json.loads(answer.content)
        summary = str(written["summary"]).strip()
        suggestions = [str(s) for s in written.get("suggestions", [])][:3]
        if not summary:
            raise ValueError("empty summary")
    except Exception as exc:
        logger.warning(f"[Owner] No AI summary: {exc}")
        from app.core.exceptions import AIServiceException

        raise AIServiceException("The AI did not answer. Please try again in a moment.")
    return {
        "summary": summary,
        "suggestions": suggestions,
        "model": answer.model,
        "created_at": iso(utc_now()),
    }
