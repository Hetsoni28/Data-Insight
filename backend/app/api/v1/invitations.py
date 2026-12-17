import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RequireRole, get_db
from app.core.config import settings
from app.core.exceptions import (
    ConflictException,
    ForbiddenException,
    ResourceNotFoundException,
    ValidationException,
)
from app.models.audit_log import AuditLog
from app.models.invitation import Invitation, InvitationStatus
from app.models.tenant import Tenant
from app.models.user import User, UserRole
from app.schemas.invitation import (
    InvitationCreate,
    InvitationResponse,
)
from app.services import email as email_service
from app.services.custom_roles import lock_custom_role

router = APIRouter(prefix="/invitations", tags=["Invitations"])


def _to_response(
    inv: Invitation, viewer: User, tenant_name: str | None = None,
) -> InvitationResponse:
    # The token lets anyone join with the invited role, so only show it to
    # someone who is allowed to grant that role.
    show_token = UserRole.can_invite(viewer.role, inv.role)
    invite_url = f"{settings.FRONTEND_URL}/invite/{inv.token}" if show_token else None
    return InvitationResponse(
        id=inv.id,
        email=inv.email,
        role=inv.role,
        status=inv.status.value if hasattr(inv.status, "value") else str(inv.status),
        tenant_id=inv.tenant_id,
        tenant_name=tenant_name
        or (inv.tenant.name if getattr(inv, "tenant", None) else "Organization"),
        token=inv.token if show_token else None,
        invite_url=invite_url,
        expires_at=inv.expires_at,
        created_at=inv.created_at,
    )


@router.post("", response_model=InvitationResponse)
async def create_invitation(
    body: InvitationCreate,
    request: Request,
    current_user: User = Depends(
        RequireRole(
            [UserRole.org_admin, UserRole.manager, UserRole.owner],
            owner_without_tenant=True,
            permission="TEAM_INVITE",
        ),
    ),
    db: AsyncSession = Depends(get_db),
):
    """Create and send an invitation to a user to join the organization."""
    # Determine target tenant
    target_tenant_id = current_user.tenant_id
    if current_user.role == UserRole.owner:
        if body.tenant_id:
            target_tenant_id = body.tenant_id

    if not target_tenant_id:
        raise ValidationException("Please select an organization for this invitation.")

    # Fetch tenant
    tenant = await db.scalar(select(Tenant).where(Tenant.id == target_tenant_id))
    if not tenant:
        raise ResourceNotFoundException("Selected organization not found.")
    org_name = tenant.name

    if body.custom_role_id:
        custom_role = await lock_custom_role(db, body.custom_role_id, tenant.id)
        if not custom_role:
            raise ResourceNotFoundException("Role not found.")
        body.role = custom_role.base_role
    if not UserRole.can_invite(current_user.role, body.role):
        raise ForbiddenException(f"You cannot invite someone as '{body.role}'.")

    # Enforce seat limits for target organization
    from app.services.quota_service import QuotaService

    quota_svc = QuotaService(db)
    await quota_svc.check_user_seats(target_tenant_id)

    clean_email = body.email.strip().lower()

    # Check if user already exists (globally)
    stmt = select(User).where(User.email == clean_email)
    existing_user = (await db.execute(stmt)).scalars().first()

    if existing_user:
        if existing_user.tenant_id == target_tenant_id:
            raise ConflictException(
                "User is already an active member of this organization.",
            )
        raise ConflictException(
            "A user with this email already has an account in another organization.",
        )

    # Check if there is already an active/pending invitation for this email in this tenant
    existing_invite_stmt = select(Invitation).where(
        Invitation.tenant_id == target_tenant_id,
        Invitation.email == clean_email,
        Invitation.status == InvitationStatus.PENDING,
    )
    existing_invite = (await db.execute(existing_invite_stmt)).scalars().first()

    # Generate secure token
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=7)

    if existing_invite:
        # Renew existing pending invite
        existing_invite.token = token
        existing_invite.role = body.role
        existing_invite.custom_role_id = body.custom_role_id
        existing_invite.expires_at = expires
        existing_invite.updated_at = datetime.now(timezone.utc)
        invitation = existing_invite
    else:
        invitation = Invitation(
            email=clean_email,
            tenant_id=target_tenant_id,
            role=body.role,
            custom_role_id=body.custom_role_id,
            token=token,
            status=InvitationStatus.PENDING,
            expires_at=expires,
        )
        db.add(invitation)

    # Audit log
    audit = AuditLog(
        tenant_id=target_tenant_id,
        user_id=current_user.id,
        action="team.invite.create",
        resource_type="invitation",
        ip_address=request.client.host if request.client else "127.0.0.1",
        extra_metadata={
            "invited_email": clean_email,
            "role": body.role,
            "org_name": org_name,
        },
    )
    db.add(audit)

    await db.commit()
    await db.refresh(invitation)

    invite_url = f"{settings.FRONTEND_URL}/invite/{token}"
    inviter_name = current_user.full_name or current_user.email

    # Dispatch branded HTML email (non-blocking)
    try:
        await email_service.send_team_invite(
            to_email=clean_email,
            invited_by=inviter_name,
            org_name=org_name,
            invite_url=invite_url,
            role=invitation.role,
        )
    except Exception as _exc:
        from loguru import logger
        logger.error(f"Failed to send invite email: {_exc}")

    return _to_response(invitation, current_user, tenant_name=org_name)


@router.get("", response_model=list[InvitationResponse])
async def list_invitations(
    status_filter: str | None = Query(None, alias="status"),
    current_user: User = Depends(
        RequireRole(
            [UserRole.org_admin, UserRole.manager, UserRole.owner],
            owner_without_tenant=True,
            permission="TEAM_INVITE",
        ),
    ),
    db: AsyncSession = Depends(get_db),
):
    """List invitations for the current organization or platform-wide for Owner."""
    if current_user.role == UserRole.owner and not current_user.tenant_id:
        stmt = select(Invitation, Tenant.name).outerjoin(
            Tenant, Invitation.tenant_id == Tenant.id,
        )
        if status_filter:
            stmt = stmt.where(Invitation.status == status_filter)
        stmt = stmt.order_by(desc(Invitation.created_at))
    else:
        stmt = (
            select(Invitation, Tenant.name)
            .outerjoin(Tenant, Invitation.tenant_id == Tenant.id)
            .where(Invitation.tenant_id == current_user.tenant_id)
        )
        if status_filter:
            stmt = stmt.where(Invitation.status == status_filter)
        stmt = stmt.order_by(desc(Invitation.created_at))

    result = await db.execute(stmt)
    rows = result.all()

    invitations_list = []
    for inv, t_name in rows:
        invitations_list.append(_to_response(inv, current_user, tenant_name=t_name))

    return invitations_list


@router.post("/{invitation_id}/resend", response_model=InvitationResponse)
async def resend_invitation(
    invitation_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(
        RequireRole(
            [UserRole.org_admin, UserRole.manager, UserRole.owner],
            owner_without_tenant=True,
            permission="TEAM_INVITE",
        ),
    ),
    db: AsyncSession = Depends(get_db),
):
    """Renew expiration by 7 days, generate fresh token, resend invite email, and return new link."""
    if current_user.role == UserRole.owner and not current_user.tenant_id:
        stmt = (
            select(Invitation, Tenant.name)
            .outerjoin(Tenant, Invitation.tenant_id == Tenant.id)
            .where(Invitation.id == invitation_id)
        )
    else:
        stmt = (
            select(Invitation, Tenant.name)
            .outerjoin(Tenant, Invitation.tenant_id == Tenant.id)
            .where(
                Invitation.id == invitation_id,
                Invitation.tenant_id == current_user.tenant_id,
            )
        )

    result = await db.execute(stmt)
    row = result.first()
    if not row:
        raise ResourceNotFoundException("Invitation not found.")

    inv, t_name = row
    org_name = t_name or "Organization"

    if not UserRole.can_invite(current_user.role, inv.role):
        raise ForbiddenException(f"You cannot invite someone as '{inv.role}'.")

    # Reset token & extend 7 days
    token = secrets.token_urlsafe(32)
    inv.token = token
    inv.status = InvitationStatus.PENDING
    inv.expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    inv.updated_at = datetime.now(timezone.utc)

    # Audit log
    audit = AuditLog(
        tenant_id=inv.tenant_id,
        user_id=current_user.id,
        action="team.invite.resend",
        resource_type="invitation",
        resource_id=str(inv.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    await db.refresh(inv)

    invite_url = f"{settings.FRONTEND_URL}/invite/{token}"
    inviter_name = current_user.full_name or current_user.email

    try:
        await email_service.send_team_invite(
            to_email=inv.email,
            invited_by=inviter_name,
            org_name=org_name,
            invite_url=invite_url,
            role=inv.role,
        )
    except Exception as _exc:
        from loguru import logger
        logger.error(f"Failed to resend invite email: {_exc}")

    return _to_response(inv, current_user, tenant_name=org_name)


@router.patch("/{invitation_id}/revoke")
@router.delete("/{invitation_id}")
async def revoke_invitation(
    invitation_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(
        RequireRole(
            [UserRole.org_admin, UserRole.manager, UserRole.owner],
            owner_without_tenant=True,
            permission="TEAM_INVITE",
        ),
    ),
    db: AsyncSession = Depends(get_db),
):
    """Revoke an active invitation."""
    if current_user.role == UserRole.owner and not current_user.tenant_id:
        stmt = select(Invitation).where(Invitation.id == invitation_id)
    else:
        stmt = select(Invitation).where(
            Invitation.id == invitation_id,
            Invitation.tenant_id == current_user.tenant_id,
        )

    invitation = (await db.execute(stmt)).scalars().first()
    if not invitation:
        raise ResourceNotFoundException("Invitation not found.")

    invitation.status = InvitationStatus.REVOKED
    invitation.updated_at = datetime.now(timezone.utc)

    audit = AuditLog(
        tenant_id=invitation.tenant_id,
        user_id=current_user.id,
        action="team.invite.revoke",
        resource_type="invitation",
        resource_id=str(invitation.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    return {"status": "success", "message": "Invitation revoked successfully."}
