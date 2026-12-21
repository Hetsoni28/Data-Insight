from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.api.deps import get_current_user, get_db, require_owner
from app.models.notification import Notification
from app.models.support import (
    PlatformIncident,
    SupportTicket,
    TicketPriority,
    TicketStatus,
    utcnow_naive,
)
from app.models.tenant import Tenant
from app.models.user import User, UserRole
from app.schemas.support import (
    PlatformIncidentCreate,
    PlatformIncidentUpdate,
    SupportTicketCreate,
    SupportTicketUpdate,
)
from app.services.audit_service import AuditService
from app.services.platform_stats import iso

router = APIRouter()

STAFF = or_(User.role == UserRole.owner, User.is_owner == True, User.is_superuser == True)


def _is_owner(user: User) -> bool:
    return bool(user.is_owner or user.role == UserRole.owner)


def _average_minutes(pairs) -> float | None:
    minutes = [(end - start).total_seconds() / 60 for start, end in pairs if end]
    return round(sum(minutes) / len(minutes), 1) if minutes else None


@router.get("/dashboard")
async def get_support_dashboard(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> dict[str, Any]:
    """Open work now, and how fast tickets were answered in the last 90 days."""
    counts = dict(
        (
            await db.execute(
                select(SupportTicket.status, func.count(SupportTicket.id)).group_by(
                    SupportTicket.status,
                ),
            )
        ).tuples().all(),
    )
    urgent = await db.scalar(
        select(func.count(SupportTicket.id)).where(
            SupportTicket.priority == TicketPriority.CRITICAL,
            SupportTicket.status.in_([TicketStatus.OPEN, TicketStatus.IN_PROGRESS]),
        ),
    )
    recent = (
        await db.execute(
            select(
                SupportTicket.created_at,
                SupportTicket.first_response_at,
                SupportTicket.resolved_at,
            ).where(SupportTicket.created_at >= utcnow_naive() - timedelta(days=90)),
        )
    ).all()
    incidents = await db.scalar(
        select(func.count(PlatformIncident.id)).where(PlatformIncident.status != "resolved"),
    )
    return {
        "open": counts.get(TicketStatus.OPEN, 0),
        "in_progress": counts.get(TicketStatus.IN_PROGRESS, 0),
        "resolved": counts.get(TicketStatus.RESOLVED, 0),
        "closed": counts.get(TicketStatus.CLOSED, 0),
        "critical": urgent or 0,
        "open_incidents": incidents or 0,
        # None until a ticket was answered or resolved
        "first_response_minutes": _average_minutes((r[0], r[1]) for r in recent),
        "resolution_minutes": _average_minutes((r[0], r[2]) for r in recent),
    }


@router.get("/staff")
async def get_staff(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> dict[str, Any]:
    """The people a ticket can be assigned to."""
    staff = (
        await db.scalars(select(User).where(User.is_active == True, STAFF).order_by(User.email))
    ).all()
    return {"data": [{"id": str(u.id), "name": u.full_name or u.email} for u in staff]}


def _tickets():
    requester, assignee = aliased(User), aliased(User)
    return (
        select(
            SupportTicket,
            Tenant.name,
            requester.full_name,
            requester.email,
            func.coalesce(assignee.full_name, assignee.email),
        )
        .outerjoin(Tenant, SupportTicket.tenant_id == Tenant.id)
        .outerjoin(requester, SupportTicket.requester_id == requester.id)
        .outerjoin(assignee, SupportTicket.assigned_to_id == assignee.id)
    )


def _ticket_out(row) -> dict[str, Any]:
    ticket, organization, requester_name, requester_email, assignee = row
    return {
        "id": str(ticket.id),
        "subject": ticket.subject,
        "description": ticket.description,
        "status": ticket.status.value,
        "priority": ticket.priority.value,
        "category": ticket.category,
        "tenant_id": str(ticket.tenant_id),
        "organization": organization,
        "requester_name": requester_name,
        "requester_email": requester_email,
        "assigned_to_id": str(ticket.assigned_to_id) if ticket.assigned_to_id else None,
        "assignee": assignee,
        "created_at": iso(ticket.created_at),
        "updated_at": iso(ticket.updated_at),
        "first_response_at": iso(ticket.first_response_at),
        "resolved_at": iso(ticket.resolved_at),
    }


async def _one_ticket(db: AsyncSession, ticket_id: UUID) -> dict[str, Any]:
    return _ticket_out((await db.execute(_tickets().where(SupportTicket.id == ticket_id))).one())


@router.get("/tickets")
async def list_tickets(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: TicketStatus | None = None,
    open_only: bool = False,
    priority: TicketPriority | None = None,
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The owner sees all tickets, everyone else the tickets of their organization."""
    where = []
    if not _is_owner(current_user):
        where.append(SupportTicket.tenant_id == current_user.tenant_id)
    if status:
        where.append(SupportTicket.status == status)
    elif open_only:
        where.append(SupportTicket.status.in_([TicketStatus.OPEN, TicketStatus.IN_PROGRESS]))
    if priority:
        where.append(SupportTicket.priority == priority)
    if search and search.strip():
        like = f"%{search.strip()}%"
        where.append(
            or_(
                SupportTicket.subject.ilike(like),
                SupportTicket.description.ilike(like),
                Tenant.name.ilike(like),
            ),
        )
    query = _tickets().where(*where)
    urgency = case(
        (SupportTicket.priority == TicketPriority.CRITICAL, 0),
        (SupportTicket.priority == TicketPriority.HIGH, 1),
        (SupportTicket.priority == TicketPriority.MEDIUM, 2),
        else_=3,
    )
    order = (urgency,) if open_only else ()
    rows = (
        await db.execute(
            query.order_by(*order, SupportTicket.created_at.desc()).offset(skip).limit(limit),
        )
    ).all()
    return {
        "total": await db.scalar(query.with_only_columns(func.count(SupportTicket.id))) or 0,
        "data": [_ticket_out(row) for row in rows],
    }


@router.post("/tickets")
async def create_ticket(
    ticket_in: SupportTicketCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Members open a ticket for their organization, the owner for any organization."""
    tenant_id = current_user.tenant_id
    if _is_owner(current_user) and ticket_in.tenant_id:
        tenant = await db.get(Tenant, ticket_in.tenant_id)
        if not tenant or tenant.is_deleted:
            raise HTTPException(status_code=404, detail="Organization not found")
        tenant_id = tenant.id
    if not tenant_id:
        raise HTTPException(status_code=422, detail="Choose the organization of this ticket.")

    ticket = SupportTicket(
        tenant_id=tenant_id,
        requester_id=current_user.id,
        subject=ticket_in.subject,
        description=ticket_in.description,
        priority=ticket_in.priority,
        category=ticket_in.category,
        tags=ticket_in.tags,
    )
    db.add(ticket)
    await db.flush()
    await AuditService.log(
        db, "support.ticket.create", user_id=current_user.id, tenant_id=tenant_id,
        resource_type="support_ticket", resource_id=str(ticket.id),
        extra_metadata={"subject": ticket.subject},
    )
    await db.commit()
    return await _one_ticket(db, ticket.id)


@router.patch("/tickets/{ticket_id}")
async def update_ticket(
    ticket_id: UUID,
    ticket_in: SupportTicketUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticket = await db.get(SupportTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    if not _is_owner(current_user) and ticket.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=403, detail="Not authorized to update this ticket")

    changes = ticket_in.model_dump(exclude_unset=True)
    if "assigned_to_id" in changes:
        if not _is_owner(current_user):
            raise HTTPException(status_code=403, detail="Only support can assign tickets.")
        person = changes["assigned_to_id"]
        if person and not await db.scalar(select(User.id).where(User.id == person, STAFF)):
            raise HTTPException(status_code=422, detail="Tickets are assigned to support staff.")

    status = changes.get("status")
    if status and status != ticket.status:
        if status in (TicketStatus.RESOLVED, TicketStatus.CLOSED):
            ticket.resolved_at = ticket.resolved_at or utcnow_naive()
        else:
            ticket.resolved_at = None
        if status != TicketStatus.OPEN and _is_owner(current_user):
            ticket.first_response_at = ticket.first_response_at or utcnow_naive()

    for field, value in changes.items():
        if value is not None or field in ("assigned_to_id", "category"):
            setattr(ticket, field, value)

    await AuditService.log(
        db, "support.ticket.update", user_id=current_user.id, tenant_id=ticket.tenant_id,
        resource_type="support_ticket", resource_id=str(ticket.id),
        extra_metadata={
            key: str(getattr(value, "value", value))
            for key, value in changes.items()
            if key in ("status", "priority", "assigned_to_id")
        },
    )
    await db.commit()
    return await _one_ticket(db, ticket.id)


@router.delete("/tickets/{ticket_id}")
async def delete_ticket(
    ticket_id: UUID,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
):
    """Remove a ticket for good. To finish one, set its status to closed instead."""
    ticket = await db.get(SupportTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    await AuditService.log(
        db, "support.ticket.delete", user_id=owner.id, tenant_id=ticket.tenant_id,
        resource_type="support_ticket", resource_id=str(ticket.id),
        extra_metadata={"subject": ticket.subject},
    )
    await db.delete(ticket)
    await db.commit()
    return {"status": "success"}


# ─── Incidents ────────────────────────────────────────────────────────────────


def _incident_out(incident: PlatformIncident) -> dict[str, Any]:
    return {
        "id": str(incident.id),
        "title": incident.title,
        "description": incident.description,
        "status": incident.status,
        "severity": incident.severity,
        "started_at": iso(incident.started_at),
        "resolved_at": iso(incident.resolved_at),
        "updated_at": iso(incident.updated_at),
    }


@router.get("/incidents")
async def list_incidents(
    db: AsyncSession = Depends(get_db), _: User = Depends(get_current_user),
):
    incidents = (
        await db.scalars(
            select(PlatformIncident).order_by(PlatformIncident.created_at.desc()).limit(200),
        )
    ).all()
    return {"data": [_incident_out(incident) for incident in incidents]}


@router.post("/incidents")
async def create_incident(
    incident_in: PlatformIncidentCreate,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
):
    incident = PlatformIncident(**incident_in.model_dump())
    if incident.status == "resolved":
        incident.resolved_at = utcnow_naive()
    db.add(incident)
    await db.flush()
    await AuditService.log(
        db, "support.incident.create", user_id=owner.id, tenant_id=owner.tenant_id,
        resource_type="support_incident", resource_id=str(incident.id),
        extra_metadata={"title": incident.title},
    )
    await db.commit()
    await db.refresh(incident)
    return _incident_out(incident)


@router.patch("/incidents/{incident_id}")
async def update_incident(
    incident_id: UUID,
    changes: PlatformIncidentUpdate,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
):
    incident = await db.get(PlatformIncident, incident_id)
    if not incident:
        raise HTTPException(status_code=404, detail="Incident not found")
    for field, value in changes.model_dump(exclude_none=True).items():
        setattr(incident, field, value)
    if incident.status == "resolved":
        incident.resolved_at = incident.resolved_at or utcnow_naive()
    else:
        incident.resolved_at = None
    await AuditService.log(
        db, "support.incident.update", user_id=owner.id, tenant_id=owner.tenant_id,
        resource_type="support_incident", resource_id=str(incident.id),
        extra_metadata={"title": incident.title, "status": incident.status},
    )
    await db.commit()
    await db.refresh(incident)
    return _incident_out(incident)


# ─── Announcements ────────────────────────────────────────────────────────────


class Announcement(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=3, max_length=2000)
    tenant_id: UUID | None = None  # None: every organization


@router.post("/broadcast")
async def send_announcement(
    announcement: Announcement,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
):
    """Put a message in the notifications of every member, or of one organization."""
    where = [
        User.is_active == True, User.id != owner.id,
        Tenant.is_active == True, Tenant.is_deleted == False,
    ]
    if announcement.tenant_id:
        where.append(Tenant.id == announcement.tenant_id)
    members = (
        await db.execute(
            select(User.id, User.tenant_id).join(Tenant, User.tenant_id == Tenant.id).where(*where),
        )
    ).all()
    if not members:
        raise HTTPException(status_code=409, detail="There is nobody to send this to.")
    db.add_all(
        Notification(
            title=announcement.title.strip(),
            message=announcement.message.strip(),
            category="System",
            type="platform.announcement",
            tenant_id=tenant_id,
            user_id=user_id,
        )
        for user_id, tenant_id in members
    )
    organizations = len({tenant_id for _user_id, tenant_id in members})
    await AuditService.log(
        db, "support.broadcast.send", user_id=owner.id, tenant_id=announcement.tenant_id,
        resource_type="support_broadcast",
        extra_metadata={"title": announcement.title, "people": len(members)},
    )
    await db.commit()
    return {"people": len(members), "organizations": organizations}
