import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import desc, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RequireRole, get_current_active_tenant_user, get_db
from app.core.tenant_context import tenant_id_or_403
from app.models.audit_log import AuditLog
from app.models.invitation import Invitation, InvitationStatus
from app.models.tenant import Tenant
from app.models.tenant_department import TenantDepartment
from app.models.tenant_role import TenantRole
from app.models.user import User, UserRole
from app.models.user_session import UserSession
from app.permissions.roles import (
    ALWAYS_ALLOWED,
    CUSTOM_ROLE_BASES,
    PERMISSION_CATALOG,
    ROLE_PERMISSIONS,
)
from app.services.custom_roles import lock_custom_role

router = APIRouter()


@router.get("/", summary="Get Team Members")
async def get_team_members(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = current_user.tenant_id
        if not tenant_id:
            raise HTTPException(
                status_code=403, detail="User does not belong to an organization",
            )

        # Use a scalar subquery for active session count to avoid N+1 query loop
        session_count_subq = (
            select(func.count(UserSession.id))
            .where(UserSession.user_id == User.id, UserSession.is_active == True)
            .scalar_subquery()
            .correlate(User)
        )

        users_stmt = (
            select(User, session_count_subq.label("active_sessions"))
            .where(User.tenant_id == tenant_id, User.is_active == True)
            .offset(skip)
            .limit(limit)
        )
        result = await db.execute(users_stmt)
        users = result.all()  # returns a list of tuples: (User, active_sessions)

        members = []
        for u, active_sessions in users:
            members.append(
                {
                    "id": str(u.id),
                    "full_name": u.full_name,
                    "email": u.email,
                    "avatar_url": u.avatar_url,
                    "employee_id": u.employee_id,
                    "department": u.department,
                    "role": u.role,
                    "custom_role_id": str(u.custom_role_id) if u.custom_role_id else None,
                    "custom_role_name": u.custom_role_name,
                    "status": "Active" if u.is_active else "Suspended",
                    "created_at": u.created_at,
                    "active_sessions": active_sessions or 0,
                },
            )

        return {"status": "success", "data": members}

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.get("/stats", summary="Get Team Stats")
async def get_team_stats(
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = current_user.tenant_id
    if not tenant_id:
        raise HTTPException(
            status_code=403, detail="User does not belong to an organization",
        )

    # Total members
    total_stmt = select(func.count(User.id)).where(User.tenant_id == tenant_id)
    total_res = await db.execute(total_stmt)
    total_members = total_res.scalar() or 0

    # Admins
    admin_stmt = select(func.count(User.id)).where(
        User.tenant_id == tenant_id, User.role == UserRole.org_admin,
    )
    admin_res = await db.execute(admin_stmt)
    total_admins = admin_res.scalar() or 0

    # Pending invites
    invite_stmt = select(func.count(Invitation.id)).where(
        Invitation.tenant_id == tenant_id, Invitation.status == InvitationStatus.PENDING,
    )
    invite_res = await db.execute(invite_stmt)
    pending_invites = invite_res.scalar() or 0

    # Online members (sessions updated in last 10 mins)
    ten_mins_ago = datetime.now(timezone.utc) - timedelta(minutes=10)
    online_stmt = (
        select(func.count(func.distinct(UserSession.user_id)))
        .join(User, UserSession.user_id == User.id)
        .where(User.tenant_id == tenant_id, UserSession.last_active_at >= ten_mins_ago)
    )
    online_res = await db.execute(online_stmt)
    online_members = online_res.scalar() or 0

    return {
        "status": "success",
        "data": {
            "total_members": total_members,
            "total_admins": total_admins,
            "pending_invitations": pending_invites,
            "online_now": online_members,
        },
    }


def _role_to_dict(role: TenantRole, members: int = 0) -> dict:
    return {
        "id": str(role.id),
        "name": role.name,
        "description": role.description,
        "base_role": role.base_role,
        "permissions": role.allowed_permissions,
        "members": members,
        "is_system": role.is_system,
        "created_at": role.created_at,
    }


@router.get("/permissions", summary="What each built-in role may do")
async def get_permission_catalog(
    current_user: User = Depends(get_current_active_tenant_user),
):
    """Feeds the role editor: every permission, and what the built-in roles allow."""
    return {
        "status": "success",
        "data": {
            "permissions": [
                {
                    "key": key,
                    "group": group,
                    "label": label,
                    "required": key in ALWAYS_ALLOWED,
                }
                for key, (group, label) in PERMISSION_CATALOG.items()
            ],
            "roles": ROLE_PERMISSIONS,
            "base_roles": list(CUSTOM_ROLE_BASES),
        },
    }


@router.get("/roles", summary="Get Organization Roles")
async def get_team_roles(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = current_user.tenant_id
        # Fetch custom roles
        stmt = (
            select(TenantRole)
            .where(TenantRole.tenant_id == tenant_id)
            .offset(skip)
            .limit(limit)
        )
        result = await db.execute(stmt)
        roles = result.scalars().all()
        members = dict(
            (
                await db.execute(
                    select(User.custom_role_id, func.count(User.id))
                    .where(User.tenant_id == tenant_id, User.custom_role_id.is_not(None))
                    .group_by(User.custom_role_id),
                )
            )
            .tuples()
            .all(),
        )

        return {
            "status": "success",
            "data": [_role_to_dict(r, members.get(r.id, 0)) for r in roles],
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


class RoleRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = Field(None, max_length=255)
    base_role: str = UserRole.viewer
    permissions: list[str] = []


# Custom roles must not look like the built-in ones
RESERVED_ROLE_NAMES = {
    "owner", "admin", "organization admin", "org admin", "manager", "analyst", "viewer",
}


async def _checked_role_values(
    body: RoleRequest, tenant_id: uuid.UUID, db: AsyncSession, role_id=None,
) -> dict:
    """Validate a role definition and return the column values to store."""
    name = " ".join(body.name.split())
    if not name:
        raise HTTPException(status_code=422, detail="Role name is required.")
    if body.base_role not in CUSTOM_ROLE_BASES:
        raise HTTPException(
            status_code=422,
            detail=f"A custom role must be based on one of: {', '.join(CUSTOM_ROLE_BASES)}.",
        )
    too_much = set(body.permissions) - set(ROLE_PERMISSIONS[body.base_role])
    if too_much:
        raise HTTPException(
            status_code=422,
            detail=f"The {body.base_role} role does not include: {', '.join(sorted(too_much))}.",
        )
    same_name = select(TenantRole.id).where(
        TenantRole.tenant_id == tenant_id, func.lower(TenantRole.name) == name.lower(),
    )
    if role_id:
        same_name = same_name.where(TenantRole.id != role_id)
    if name.lower().replace("_", " ") in RESERVED_ROLE_NAMES or await db.scalar(same_name):
        raise HTTPException(status_code=409, detail=f"Role '{name}' already exists.")

    role = TenantRole(
        permissions={"base_role": body.base_role, "allowed": body.permissions},
    )
    return {
        "name": name,
        "description": body.description or None,
        "permissions": {"base_role": body.base_role, "allowed": role.allowed_permissions},
    }


async def _get_custom_role(
    role_id: uuid.UUID, tenant_id: uuid.UUID, db: AsyncSession,
) -> TenantRole:
    role = await lock_custom_role(db, role_id, tenant_id)
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")
    return role


def _audit(request: Request, user: User, action: str, role: TenantRole) -> AuditLog:
    return AuditLog(
        tenant_id=user.tenant_id,
        user_id=user.id,
        action=action,
        resource_type="role",
        resource_id=str(role.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
        extra_metadata={"name": role.name, **(role.permissions or {})},
    )


@router.post(
    "/roles",
    status_code=201,
    summary="Create a custom role",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def create_team_role(
    body: RoleRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    """A custom role is a built-in role with some permissions switched off."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    role = TenantRole(
        id=uuid.uuid4(),
        tenant_id=tenant_id,
        is_system=False,
        **await _checked_role_values(body, tenant_id, db),
    )
    db.add(role)
    db.add(_audit(request, current_user, "team.role.create", role))
    await db.commit()
    return {"status": "success", "data": _role_to_dict(role)}


@router.put(
    "/roles/{role_id}",
    summary="Change a custom role",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def update_team_role(
    role_id: uuid.UUID,
    body: RoleRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    """Members with this role get the new permissions with their next click."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    role = await _get_custom_role(role_id, tenant_id, db)
    for field, value in (
        await _checked_role_values(body, tenant_id, db, role_id)
    ).items():
        setattr(role, field, value)

    members = (
        (await db.execute(select(User).where(User.custom_role_id == role.id)))
        .scalars()
        .all()
    )
    for member in members:  # a new base role applies to them as well
        if member.role != role.base_role:
            member.assign_custom_role(role)
    await db.execute(
        update(Invitation)
        .where(Invitation.custom_role_id == role.id)
        .values(role=role.base_role),
    )
    db.add(_audit(request, current_user, "team.role.update", role))
    await db.commit()
    return {"status": "success", "data": _role_to_dict(role, len(members))}


@router.delete(
    "/roles/{role_id}",
    summary="Delete a custom role nobody uses",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def delete_team_role(
    role_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    role = await _get_custom_role(role_id, tenant_id_or_403(current_user.tenant_id), db)
    in_use = await db.scalar(
        select(func.count(User.id)).where(User.custom_role_id == role.id),
    )
    invited = await db.scalar(
        select(func.count(Invitation.id)).where(
            Invitation.custom_role_id == role.id,
            Invitation.status == InvitationStatus.PENDING,
        ),
    )
    if in_use or invited:
        raise HTTPException(
            status_code=409,
            detail="Give the members and pending invitations with this role another role first.",
        )
    db.add(_audit(request, current_user, "team.role.delete", role))
    await db.delete(role)
    await db.commit()
    return {"status": "success", "message": "Role deleted"}


@router.get("/departments", summary="Get Organization Departments")
async def get_team_departments(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = current_user.tenant_id
    stmt = (
        select(TenantDepartment)
        .where(TenantDepartment.tenant_id == tenant_id)
        .offset(skip)
        .limit(limit)
    )
    result = await db.execute(stmt)
    departments = result.scalars().all()

    return {
        "status": "success",
        "data": [
            {
                "id": str(d.id),
                "name": d.name,
                "description": d.description,
                "created_at": d.created_at,
            }
            for d in departments
        ],
    }


class InviteMemberRequest(BaseModel):
    email: EmailStr
    role: str
    custom_role_id: uuid.UUID | None = None  # replaces `role` by its base role


@router.get("/invitations", summary="Get Organization Invitations")
async def get_team_invitations(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        from app.core.config import settings

        tenant_id = current_user.tenant_id
        stmt = (
            select(Invitation)
            .where(Invitation.tenant_id == tenant_id)
            .order_by(desc(Invitation.created_at))
            .offset(skip)
            .limit(limit)
        )
        result = await db.execute(stmt)
        invitations = result.scalars().all()

        return {
            "status": "success",
            "data": [
                {
                    "id": str(i.id),
                    "email": i.email,
                    "role": i.role,
                    "custom_role_id": str(i.custom_role_id) if i.custom_role_id else None,
                    "status": (
                        i.status.value if hasattr(i.status, "value") else str(i.status)
                    ),
                    # The token lets anyone join with the invited role, so only
                    # show it to someone who is allowed to grant that role.
                    **(
                        {
                            "token": i.token,
                            "invite_url": f"{settings.FRONTEND_URL}/invite/{i.token}",
                        }
                        if UserRole.can_invite(current_user.role, i.role)
                        else {"token": None, "invite_url": None}
                    ),
                    "expires_at": i.expires_at,
                    "created_at": i.created_at,
                }
                for i in invitations
            ],
        }

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.post(
    "/invitations",
    summary="Invite a New Member",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def invite_team_member(
    req: InviteMemberRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    if req.custom_role_id:
        req.role = (await _get_custom_role(req.custom_role_id, tenant_id, db)).base_role
    if not UserRole.can_invite(current_user.role, req.role):
        raise HTTPException(
            status_code=403, detail=f"You cannot invite someone as '{req.role}'.",
        )

    from app.core.config import settings
    from app.models.tenant import Tenant
    from app.services import email as email_service

    # Phase 5: Quota Enforcement
    from app.services.entitlements import BillingResource, check_quota, get_usage

    tenant = await db.scalar(select(Tenant).where(Tenant.id == tenant_id))
    if tenant is None:
        raise HTTPException(status_code=404, detail="Organization not found.")
    usage = await get_usage(tenant, db)
    quota = check_quota(tenant, usage, BillingResource.USERS)
    if not quota.allowed:
        raise HTTPException(
            status_code=402,
            detail="User seat limit exceeded for your organization's plan.",
        )

    clean_email = req.email.strip().lower()

    # Check if user already exists
    stmt = select(User).where(User.tenant_id == tenant_id, User.email == clean_email)
    res = await db.execute(stmt)
    if res.scalars().first():
        raise HTTPException(
            status_code=400, detail="User already exists in this organization",
        )

    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=7)

    # Check for existing pending invite
    existing_invite_stmt = select(Invitation).where(
        Invitation.tenant_id == tenant_id,
        Invitation.email == clean_email,
        Invitation.status == InvitationStatus.PENDING,
    )
    existing_invite = (await db.execute(existing_invite_stmt)).scalars().first()

    if existing_invite:
        existing_invite.token = token
        existing_invite.role = req.role
        existing_invite.custom_role_id = req.custom_role_id
        existing_invite.expires_at = expires
        existing_invite.updated_at = datetime.now(timezone.utc)
        invitation = existing_invite
    else:
        invitation = Invitation(
            email=clean_email,
            tenant_id=tenant_id,
            role=req.role,
            custom_role_id=req.custom_role_id,
            token=token,
            status=InvitationStatus.PENDING,
            expires_at=expires,
        )
        db.add(invitation)

    # Audit log
    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="team.invite",
        resource_type="invitation",
        ip_address=request.client.host if request.client else "127.0.0.1",
        extra_metadata={"invited_email": clean_email, "role": req.role},
    )
    db.add(audit)

    await db.commit()
    await db.refresh(invitation)

    invite_url = f"{settings.FRONTEND_URL}/invite/{token}"
    inviter_name = current_user.full_name or current_user.email
    tenant = await db.scalar(select(Tenant).where(Tenant.id == tenant_id))
    org_name = tenant.name if tenant else "Organization"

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
        logger.error(f"Failed to send team invite email: {_exc}")

    return {
        "status": "success",
        "message": "Invitation sent successfully",
        "data": {
            "id": str(invitation.id),
            "email": invitation.email,
            "role": invitation.role,
            "status": (
                invitation.status.value
                if hasattr(invitation.status, "value")
                else str(invitation.status)
            ),
            "token": invitation.token,
            "invite_url": invite_url,
            "expires_at": invitation.expires_at,
            "created_at": invitation.created_at,
        },
    }


@router.post(
    "/invitations/{invitation_id}/resend",
    summary="Resend an Invitation",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def resend_team_invitation(
    invitation_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    from app.core.config import settings
    from app.services import email as email_service

    tenant_id = current_user.tenant_id
    stmt = select(Invitation).where(
        Invitation.id == invitation_id, Invitation.tenant_id == tenant_id,
    )
    res = await db.execute(stmt)
    inv = res.scalars().first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")

    if not UserRole.can_invite(current_user.role, inv.role):
        raise HTTPException(
            status_code=403, detail=f"You cannot invite someone as '{inv.role}'.",
        )

    token = secrets.token_urlsafe(32)
    inv.token = token
    inv.status = InvitationStatus.PENDING
    inv.expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    inv.updated_at = datetime.now(timezone.utc)

    audit = AuditLog(
        tenant_id=tenant_id,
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
    tenant = await db.scalar(select(Tenant).where(Tenant.id == tenant_id))
    org_name = tenant.name if tenant else "Organization"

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
        logger.error(f"Failed to resend team invite email: {_exc}")

    return {
        "status": "success",
        "message": "Invitation resent successfully",
        "data": {
            "id": str(inv.id),
            "email": inv.email,
            "role": inv.role,
            "status": (
                inv.status.value if hasattr(inv.status, "value") else str(inv.status)
            ),
            "token": inv.token,
            "invite_url": invite_url,
            "expires_at": inv.expires_at,
        },
    }


@router.patch(
    "/invitations/{invitation_id}/revoke",
    summary="Revoke an Invitation",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def revoke_team_invitation(
    invitation_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = current_user.tenant_id
        stmt = select(Invitation).where(
            Invitation.id == invitation_id, Invitation.tenant_id == tenant_id,
        )
        res = await db.execute(stmt)
        inv = res.scalars().first()

        if not inv:
            raise HTTPException(status_code=404, detail="Invitation not found")

        inv.status = InvitationStatus.REVOKED
        inv.updated_at = datetime.now(timezone.utc)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="team.invite.revoke",
            resource_type="invitation",
            resource_id=str(inv.id),
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)

        await db.commit()
        return {"status": "success", "message": "Invitation revoked"}

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


@router.get(
    "/audit-logs",
    summary="Get Security & Audit Logs",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def get_team_audit_logs(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    tenant_id = current_user.tenant_id

    # Join with User to get the actor's email/name
    stmt = (
        select(AuditLog, User)
        .outerjoin(User, AuditLog.user_id == User.id)
        .where(AuditLog.tenant_id == tenant_id)
        .order_by(desc(AuditLog.created_at))
        .offset(skip)
        .limit(limit)
    )
    result = await db.execute(stmt)

    logs = []
    for log, user in result:
        logs.append(
            {
                "id": str(log.id),
                "action": log.action,
                "resource_type": log.resource_type,
                "resource_id": log.resource_id,
                "severity": log.severity,
                "module": log.module,
                "ip_address": log.ip_address,
                "status": log.status,
                "created_at": log.created_at,
                "extra_metadata": log.extra_metadata,
                "actor": {
                    "name": user.full_name if user else "System",
                    "email": user.email if user else None,
                },
            },
        )

    count_stmt = select(func.count(AuditLog.id)).where(AuditLog.tenant_id == tenant_id)
    total_res = await db.execute(count_stmt)
    total = total_res.scalar() or 0

    return {"status": "success", "data": logs, "total": total}


@router.get(
    "/active-sessions",
    summary="Get Active Sessions",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def get_team_active_sessions(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tenant_id = current_user.tenant_id

        # Active sessions in the last 24h
        twenty_four_hours_ago = datetime.now(timezone.utc) - timedelta(hours=24)
        stmt = (
            select(UserSession, User)
            .join(User, UserSession.user_id == User.id)
            .where(
                User.tenant_id == tenant_id,
                UserSession.is_active == True,
                UserSession.last_active_at >= twenty_four_hours_ago,
            )
            .order_by(desc(UserSession.last_active_at))
            .offset(skip)
            .limit(limit)
        )

        result = await db.execute(stmt)

        sessions = []
        for session, user in result:
            sessions.append(
                {
                    "id": str(session.id),
                    "user_name": user.full_name,
                    "user_email": user.email,
                    "device_name": session.device_name,
                    "os": session.os,
                    "browser": session.browser,
                    "location": session.location,
                    "ip_address": session.ip_address,
                    "last_active_at": session.last_active_at,
                    "created_at": session.created_at,
                },
            )

        count_stmt = (
            select(func.count(UserSession.id))
            .join(User, UserSession.user_id == User.id)
            .where(
                User.tenant_id == tenant_id,
                UserSession.is_active == True,
                UserSession.last_active_at >= twenty_four_hours_ago,
            )
        )
        total_res = await db.execute(count_stmt)
        total = total_res.scalar() or 0

        return {"status": "success", "data": sessions, "total": total}

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="An unexpected error occurred.")


class ChangeTeamMemberRoleRequest(BaseModel):
    role: str | None = None
    custom_role_id: uuid.UUID | None = None


@router.patch(
    "/members/{user_id}/role",
    summary="Change a team member's role (Org Admin only)",
    dependencies=[Depends(RequireRole(["org_admin"]))],
)
async def change_team_member_role(
    user_id: uuid.UUID,
    body: ChangeTeamMemberRoleRequest,
    request: Request,
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    # Org admin can only assign these roles — not org_admin or owner
    allowed_roles = [UserRole.manager, UserRole.analyst, UserRole.viewer]
    if not body.custom_role_id and body.role not in allowed_roles:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid role '{body.role}'. Org Admin can assign: {', '.join(allowed_roles)}",
        )

    tenant_id = current_user.tenant_id
    if not tenant_id:
        raise HTTPException(
            status_code=403, detail="You do not belong to an organization.",
        )

    # Fetch the target user — must be in the same tenant
    stmt = select(User).where(User.id == user_id, User.tenant_id == tenant_id)
    result = await db.execute(stmt)
    target_user = result.scalars().first()

    if not target_user:
        raise HTTPException(
            status_code=404, detail="Team member not found in your organization.",
        )

    if target_user.is_owner:
        raise HTTPException(
            status_code=403, detail="Cannot change the Platform Owner's role.",
        )

    if target_user.id == current_user.id:
        raise HTTPException(status_code=403, detail="You cannot change your own role.")

    old_role = target_user.custom_role_name or target_user.role
    if body.custom_role_id:
        target_user.assign_custom_role(
            await _get_custom_role(body.custom_role_id, tenant_id, db),
        )
    elif body.role:  # checked against allowed_roles above
        target_user.role = body.role
    new_role = target_user.custom_role_name or target_user.role

    # Audit log
    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="team.member.role_changed",
        resource_type="user",
        resource_id=str(target_user.id),
        ip_address=request.client.host if request.client else "127.0.0.1",
        extra_metadata={
            "from_role": old_role,
            "to_role": new_role,
            "target_email": target_user.email,
        },
    )
    db.add(audit)
    await db.commit()
    await db.refresh(target_user)

    return {
        "status": "success",
        "message": f"Role changed from '{old_role}' to '{new_role}' for {target_user.email}.",
        "data": {
            "id": str(target_user.id),
            "email": target_user.email,
            "role": target_user.role,
            "custom_role_id": (
                str(target_user.custom_role_id) if target_user.custom_role_id else None
            ),
            "custom_role_name": target_user.custom_role_name,
        },
    }
