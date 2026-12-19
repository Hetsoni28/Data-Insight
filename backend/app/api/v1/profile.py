import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import desc, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.core.exceptions import ResourceNotFoundException
from app.models.ai_token_usage import AITokenUsage
from app.models.api_key import ApiKey
from app.models.audit_log import AuditLog
from app.models.auth import LoginHistory
from app.models.dataset import Dataset
from app.models.report import Report
from app.models.user import User, UserRole
from app.models.user_activity import UserActivity
from app.models.user_profile import UserProfile
from app.models.user_session import UserSession
from app.schemas.audit_log import AuditLogResponse
from app.schemas.profile import (
    FullProfileResponse,
    ProfileStatsResponse,
    UserActivityResponse,
    UserProfileResponse,
    UserProfileUpdate,
    UserSessionResponse,
)
from app.schemas.user import UserResponse
from app.services.notification_service import NotificationService

router = APIRouter(prefix="/profile", tags=["Executive Profile"])


@router.get(
    "/me", response_model=FullProfileResponse, summary="Get Full Profile & Stats",
)
async def get_full_profile(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    # Fetch profile
    stmt = select(UserProfile).where(UserProfile.user_id == current_user.id)
    result = await db.execute(stmt)
    profile = result.scalars().first()

    tenant_id = current_user.tenant_id
    users_managed = 0
    reports_generated = 0
    datasets_uploaded = 0
    ai_requests = 0
    api_calls = 0
    storage_used_bytes = 0

    if tenant_id:
        users_managed = (
            await db.scalar(select(func.count()).where(User.tenant_id == tenant_id))
            or 0
        )
        reports_generated = (
            await db.scalar(select(func.count()).where(Report.tenant_id == tenant_id))
            or 0
        )
        datasets_uploaded = (
            await db.scalar(select(func.count()).where(Dataset.tenant_id == tenant_id))
            or 0
        )
        ai_requests = (
            await db.scalar(
                select(func.count()).where(AITokenUsage.tenant_id == tenant_id),
            )
            or 0
        )
        api_calls = (
            await db.scalar(
                select(func.sum(ApiKey.usage_count)).where(
                    ApiKey.user_id == current_user.id,
                ),
            )
            or 0
        )
        storage_used_bytes = (
            await db.scalar(
                select(func.sum(Dataset.file_size_bytes)).where(
                    Dataset.tenant_id == tenant_id,
                ),
            )
            or 0
        )

    # Calculate Profile Completion
    completion_score = 0
    if current_user.full_name:
        completion_score += 20
    if current_user.avatar_url:
        completion_score += 10
    if profile:
        if profile.company_name:
            completion_score += 20
        if profile.job_title:
            completion_score += 20
        if profile.department:
            completion_score += 20
        if profile.linkedin_url:
            completion_score += 10

    # Calculate Security Score
    sec_score = 30  # Base
    if current_user.is_email_verified:
        sec_score += 20
    if profile:
        sec_score += 10

    # Check active sessions count
    active_sessions_count = (
        await db.scalar(
            select(func.count()).where(
                UserSession.user_id == current_user.id, UserSession.is_active == True,
            ),
        )
        or 0
    )
    if active_sessions_count < 5:
        sec_score += 20

    # Assume passwords are strong for demo (+20)
    sec_score += 20

    sec_score = min(sec_score, 100)

    stats = ProfileStatsResponse(
        organizations_created=1 if tenant_id else 0,
        users_managed=users_managed,
        reports_generated=reports_generated,
        datasets_uploaded=datasets_uploaded,
        ai_requests=ai_requests,
        api_calls=int(api_calls),
        storage_used_mb=(
            int(storage_used_bytes / (1024 * 1024)) if storage_used_bytes else 0
        ),
        profile_completion_percentage=completion_score,
        security_score=sec_score,
    )

    return {
        "user": UserResponse.model_validate(current_user),
        "profile": profile,
        "stats": stats,
    }


@router.patch("/me", response_model=UserProfileResponse, summary="Update Profile")
async def update_profile(
    updates: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(UserProfile).where(UserProfile.user_id == current_user.id)
    result = await db.execute(stmt)
    profile = result.scalars().first()

    if not profile:
        profile = UserProfile(user_id=current_user.id)
        db.add(profile)

    update_data = updates.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(profile, key, value)

    await db.commit()
    await db.refresh(profile)
    return profile


@router.get(
    "/sessions",
    response_model=list[UserSessionResponse],
    summary="List Active Sessions",
)
async def list_sessions(
    request: Request,
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(UserSession)
        .where(UserSession.user_id == current_user.id, UserSession.is_active == True)
        .order_by(desc(UserSession.last_active_at))
    )

    result = await db.execute(stmt)
    sessions = result.scalars().all()

    current_session_id = getattr(request.state, "session_id", None)
    res = []
    for s in sessions:
        # Using model_validate to convert ORM to Pydantic, then dump to dict to add is_current
        s_dict = UserSessionResponse.model_validate(s).model_dump()
        s_dict["is_current"] = s.id == current_session_id
        res.append(s_dict)

    return res


@router.delete("/sessions/{session_id}", summary="Terminate a specific session")
async def terminate_session(
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(UserSession).where(
        UserSession.id == session_id, UserSession.user_id == current_user.id,
    )
    result = await db.execute(stmt)
    session = result.scalars().first()

    if not session:
        raise ResourceNotFoundException("Session not found")

    session.is_active = False
    await db.commit()
    return {"message": "Session terminated"}


@router.delete("/sessions", summary="Terminate all other sessions")
async def terminate_all_other_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = update(UserSession).where(UserSession.user_id == current_user.id)
    current_session_id = getattr(request.state, "session_id", None)
    if current_session_id:
        stmt = stmt.where(UserSession.id != current_session_id)
    await db.execute(stmt.values(is_active=False))
    await db.commit()
    return {"message": "All other sessions terminated"}


@router.post("/data-export", summary="Download a copy of my personal data")
async def export_my_data(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    """Everything the platform stores about the signed-in person, as JSON."""

    async def rows(model, owner_column, limit: int = 1000):
        stmt = (
            select(model)
            .where(owner_column == current_user.id)
            .order_by(desc(model.created_at))
            .limit(limit)
        )
        return (await db.execute(stmt)).scalars().all()

    profile = await db.scalar(
        select(UserProfile).where(UserProfile.user_id == current_user.id),
    )
    data = {
        "exported_at": datetime.now(timezone.utc),
        "account": UserResponse.model_validate(current_user),
        "profile": UserProfileResponse.model_validate(profile) if profile else None,
        "sessions": [
            UserSessionResponse.model_validate(s)
            for s in await rows(UserSession, UserSession.user_id)
        ],
        "login_history": [
            {
                "ip_address": h.ip_address,
                "success": h.success,
                "created_at": h.created_at,
            }
            for h in await rows(LoginHistory, LoginHistory.user_id)
        ],
        "activity": [
            UserActivityResponse.model_validate(a)
            for a in await rows(UserActivity, UserActivity.user_id)
        ],
        "audit_log": [
            AuditLogResponse.model_validate(a)
            for a in await rows(AuditLog, AuditLog.user_id)
        ],
        "datasets": [
            {"id": d.id, "name": d.name, "created_at": d.created_at}
            for d in await rows(Dataset, Dataset.uploaded_by_id)
        ],
        "reports": [
            {"id": r.id, "title": r.title, "created_at": r.created_at}
            for r in await rows(Report, Report.created_by_id)
        ],
    }
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            action="account.data_export",
            resource_type="user",
            resource_id=str(current_user.id),
        ),
    )
    await db.commit()
    return JSONResponse(
        jsonable_encoder(data),
        headers={"Content-Disposition": 'attachment; filename="my-data.json"'},
    )


@router.post("/delete-request", summary="Ask an admin to delete my account")
async def request_account_deletion(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    """Notifies the organization's admins. Does not delete anything by itself."""
    action = "account.deletion_requested"
    recent = await db.scalar(
        select(AuditLog.id)
        .where(
            AuditLog.user_id == current_user.id,
            AuditLog.action == action,
            AuditLog.created_at >= datetime.now(timezone.utc) - timedelta(days=1),
        )
        .limit(1),
    )
    if recent:
        return {"status": "success", "message": "Your request was already sent."}

    admin_ids: list[uuid.UUID | None] = []
    if current_user.tenant_id:
        admin_ids = list(
            await db.scalars(
                select(User.id).where(
                    User.tenant_id == current_user.tenant_id,
                    User.role == UserRole.org_admin,
                    User.is_active == True,
                    User.id != current_user.id,
                ),
            ),
        )
    # Without another admin it goes to the platform owner (no user and no tenant)
    for admin_id in admin_ids or [None]:
        await NotificationService.create_notification(
            session=db,
            title="Account Deletion Request",
            message=f"{current_user.full_name or current_user.email} "
            f"({current_user.email}) asked for their account to be deleted.",
            category="Security",
            priority="High",
            notif_type="account.deletion_requested",
            icon="users",
            user_id=admin_id,
        )
    db.add(
        AuditLog(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            action=action,
            resource_type="user",
            resource_id=str(current_user.id),
        ),
    )
    await db.commit()
    return {"status": "success", "message": "Your request was sent to an administrator."}


@router.get(
    "/activity",
    response_model=list[UserActivityResponse],
    summary="Get recent activity",
)
async def get_activity(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(UserActivity)
        .where(UserActivity.user_id == current_user.id)
        .order_by(desc(UserActivity.created_at))
        .limit(50)
    )
    result = await db.execute(stmt)
    return result.scalars().all()


@router.get(
    "/audit", response_model=list[AuditLogResponse], summary="Get personal audit logs",
)
async def get_audit(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(AuditLog)
        .where(AuditLog.user_id == current_user.id)
        .order_by(desc(AuditLog.created_at))
        .limit(100)
    )
    result = await db.execute(stmt)
    return result.scalars().all()


@router.post("/avatar", summary="Upload profile avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    # In a real app, upload to S3/GCS. For this demo, we'll store a data URL if it's small enough,
    # or just pretend we saved it and return a mock URL.
    # Let's read the file and convert to base64 data URL for simplicity in the demo.
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 5MB)")

    import base64

    b64_content = base64.b64encode(content).decode("utf-8")
    data_url = f"data:{file.content_type};base64,{b64_content}"

    current_user.avatar_url = data_url
    await db.commit()

    return {"avatar_url": data_url}


@router.delete("/avatar", summary="Remove profile avatar")
async def remove_avatar(
    current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    current_user.avatar_url = None
    await db.commit()
    return {"message": "Avatar removed"}
