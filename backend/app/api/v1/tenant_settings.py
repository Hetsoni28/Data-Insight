import secrets
from typing import Any

import asyncpg
from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Request,
    UploadFile,
)
from loguru import logger
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RequireRole, get_db
from app.api.v1.public import logo_path
from app.core.storage import DATASETS_BUCKET, upload_file
from app.core.tenant_context import tenant_id_or_403
from app.models.audit_log import AuditLog
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.tenant import TenantResponse, TenantUpdateRequest
from app.services import email as email_service
from app.services.domain_verification import (
    normalize_domain,
    owns_domain,
    verification_record,
)

router = APIRouter()

MAX_LOGO_BYTES = 2 * 1024 * 1024


class TenantBrandingUpdateRequest(BaseModel):
    logo_url: str | None = None
    white_label_config: dict | None = None


@router.get(
    "/profile", response_model=TenantResponse, summary="Get Organization Profile",
)
async def get_tenant_profile(
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Get the organization's current profile settings."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(Tenant).where(Tenant.id == tenant_id)
    res = await db.execute(stmt)
    tenant = res.scalars().first()

    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    return tenant


@router.patch(
    "/profile", response_model=TenantResponse, summary="Update Organization Profile",
)
async def update_tenant_profile(
    req: TenantUpdateRequest,
    request: Request,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Update the organization's profile settings."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(Tenant).where(Tenant.id == tenant_id)
    res = await db.execute(stmt)
    tenant = res.scalars().first()

    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    # Update allowed fields
    if req.name is not None:
        tenant.name = req.name
    if req.domain is not None:
        tenant.domain = req.domain
    if req.industry is not None:
        tenant.industry = req.industry
    if req.timezone is not None:
        tenant.timezone = req.timezone
    if req.currency is not None:
        tenant.currency = req.currency

    # Create audit log
    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="tenant.profile.updated",
        resource_type="tenant",
        resource_id=str(tenant.id),
        extra_metadata={"updates": req.model_dump(exclude_unset=True)},
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    await db.refresh(tenant)
    return tenant


@router.get("/branding", summary="Get Organization Branding")
async def get_tenant_branding(
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Get the organization's branding configurations."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(Tenant).where(Tenant.id == tenant_id)
    res = await db.execute(stmt)
    tenant = res.scalars().first()

    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    return {
        "logo_url": tenant.logo_url,
        "white_label_config": tenant.white_label_config or {},
    }


@router.patch("/branding", summary="Update Organization Branding")
async def update_tenant_branding(
    req: TenantBrandingUpdateRequest,
    request: Request,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Update the organization's branding configurations."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(Tenant).where(Tenant.id == tenant_id)
    res = await db.execute(stmt)
    tenant = res.scalars().first()

    if not tenant:
        raise HTTPException(status_code=404, detail="Organization not found")

    if req.logo_url is not None:
        tenant.logo_url = req.logo_url
    if req.white_label_config is not None:
        tenant.white_label_config = req.white_label_config

    # Create audit log
    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="tenant.branding.updated",
        resource_type="tenant",
        resource_id=str(tenant.id),
        extra_metadata={"updates": req.model_dump(exclude_unset=True)},
        ip_address=request.client.host if request.client else "127.0.0.1",
    )
    db.add(audit)

    await db.commit()
    await db.refresh(tenant)

    return {
        "logo_url": tenant.logo_url,
        "white_label_config": tenant.white_label_config or {},
    }


class ConfigUpdateRequest(BaseModel):
    config: dict


def _create_config_endpoints(router, path_prefix: str, field_name: str, summary: str):
    @router.get(f"/{path_prefix}", summary=f"Get Organization {summary}")
    async def get_config(
        current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
        db: AsyncSession = Depends(get_db),
    ) -> Any:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        stmt = select(Tenant).where(Tenant.id == tenant_id)
        res = await db.execute(stmt)
        tenant = res.scalars().first()
        if not tenant:
            raise HTTPException(status_code=404, detail="Organization not found")
        return getattr(tenant, field_name) or {}

    @router.patch(f"/{path_prefix}", summary=f"Update Organization {summary}")
    async def update_config(
        req: ConfigUpdateRequest,
        request: Request,
        current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
        db: AsyncSession = Depends(get_db),
    ) -> Any:
        tenant_id = tenant_id_or_403(current_user.tenant_id)
        stmt = select(Tenant).where(Tenant.id == tenant_id)
        res = await db.execute(stmt)
        tenant = res.scalars().first()
        if not tenant:
            raise HTTPException(status_code=404, detail="Organization not found")

        setattr(tenant, field_name, req.config)

        audit = AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action=f"tenant.{path_prefix}.updated",
            resource_type="tenant",
            resource_id=str(tenant.id),
            extra_metadata={"updates": req.model_dump(exclude_unset=True)},
            ip_address=request.client.host if request.client else "127.0.0.1",
        )
        db.add(audit)
        await db.commit()
        await db.refresh(tenant)
        return getattr(tenant, field_name) or {}


# Register dynamic endpoints for simple JSON config fields
_create_config_endpoints(router, "security", "sso_config", "Security Config")
_create_config_endpoints(
    router, "data-connections", "data_connections_config", "Data Connections Config",
)
_create_config_endpoints(
    router, "integrations", "integrations_config", "Integrations Config",
)
_create_config_endpoints(
    router, "notifications", "notifications_config", "Notifications Config",
)
_create_config_endpoints(router, "advanced", "advanced_config", "Advanced Config")


@router.get("/audit-logs", summary="Get Organization Audit Logs")
async def get_tenant_audit_logs(
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Get the organization's audit logs."""
    tenant_id = tenant_id_or_403(current_user.tenant_id)
    # Fetch top 50 recent audit logs for the tenant
    stmt = (
        select(AuditLog, User.email)
        .outerjoin(User, AuditLog.user_id == User.id)
        .where(AuditLog.tenant_id == tenant_id)
        .order_by(AuditLog.created_at.desc())
        .limit(50)
    )
    res = await db.execute(stmt)

    logs = []
    for log, email in res:
        logs.append(
            {
                "id": str(log.id),
                "action": log.action,
                "resource_type": log.resource_type,
                "ip_address": log.ip_address,
                "status": log.status,
                "created_at": log.created_at.isoformat(),
                "user_email": email or "System",
            },
        )

    return logs


# --- ADVANCED BUSINESS LOGIC ENDPOINTS ---


class DataConnectionTestRequest(BaseModel):
    provider: str
    host: str | None = None
    port: int | None = None
    database: str | None = None
    username: str | None = None
    password: str | None = None


@router.post("/data-connections/test", summary="Test Data Connection")
async def test_data_connection(
    req: DataConnectionTestRequest,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Real validation for a data connection."""
    if req.provider.lower() == "postgres":
        if not (req.host and req.username and req.password and req.database):
            raise HTTPException(
                status_code=400,
                detail="Postgres connection requires host, database, username, and password.",
            )

        try:
            connection = await asyncpg.connect(
                host=req.host,
                port=req.port or 5432,
                user=req.username,
                password=req.password,
                database=req.database,
                timeout=5,
            )
            await connection.close()
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Database connection failed: {str(e) or type(e).__name__}",
            )
        return {
            "status": "success",
            "message": "Successfully connected to Postgres.",
        }

    if req.provider.lower() == "snowflake":
        raise HTTPException(
            status_code=400, detail="Snowflake connections are not supported yet.",
        )

    raise HTTPException(status_code=400, detail="Unsupported provider.")


class DomainVerifyRequest(BaseModel):
    domain: str


@router.post("/advanced/verify-domain", summary="Verify Custom Domain DNS")
async def verify_custom_domain(
    req: DomainVerifyRequest,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Check that the organization controls the domain, using a DNS TXT record."""
    domain = normalize_domain(req.domain)
    if not domain:
        raise HTTPException(status_code=400, detail="Invalid domain format.")

    tenant_id = tenant_id_or_403(current_user.tenant_id)
    tenant = await db.scalar(select(Tenant).where(Tenant.id == tenant_id))
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    record = verification_record(tenant_id, domain)
    if not await owns_domain(tenant_id, domain):
        return {
            "status": "failed",
            "message": (
                "The verification record was not found. Add the TXT record below at "
                "your domain provider and try again. Changes can take up to an hour."
            ),
            "domain": domain,
            "record": record,
        }

    # The DNS record proves ownership, so an older claim by somebody else ends here
    await db.execute(
        update(Tenant)
        .where(Tenant.custom_domain == domain, Tenant.id != tenant_id)
        .values(custom_domain=None, custom_domain_status=None)
        .execution_options(synchronize_session=False),
    )
    tenant.custom_domain = domain
    tenant.custom_domain_status = "verified"
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="tenant.domain.verified",
            resource_type="tenant",
            resource_id=str(tenant_id),
            extra_metadata={"domain": domain},
        ),
    )
    await db.commit()

    return {
        "status": "verified",
        "message": "Domain successfully verified.",
        "domain": domain,
        "record": record,
    }


class IntegrationConnectRequest(BaseModel):
    provider: str
    api_key: str | None = None


@router.post("/integrations/connect", summary="Connect Third-Party Integration")
async def connect_integration(
    req: IntegrationConnectRequest,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """No integration exists yet, so no key is accepted or stored."""
    raise HTTPException(
        status_code=501,
        detail=f"The {req.provider.capitalize()} integration is not available yet.",
    )


class NotificationTestRequest(BaseModel):
    type: str


@router.post("/notifications/test", summary="Send Test Notification")
async def test_notification(
    req: NotificationTestRequest,
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Send a real test notification to verify notification settings are working."""
    if req.type.lower() not in ("email", "all"):
        raise HTTPException(
            status_code=501,
            detail=f"{req.type.capitalize()} notifications are not available yet.",
        )
    if not email_service.smtp_is_configured():
        raise HTTPException(
            status_code=503, detail="Email sending is not set up on this server.",
        )

    try:
        await email_service.send_test_email(current_user.email)
    except Exception as e:
        logger.error(f"[Email] Test notification failed: {e}")
        raise HTTPException(
            status_code=502,
            detail="The email server did not accept the message. Check the SMTP settings.",
        )
    return {
        "status": "success",
        "message": f"Test email sent to {current_user.email}.",
    }


@router.post("/branding/logo", summary="Upload Organization Logo")
async def upload_tenant_logo(
    file: UploadFile = File(...),
    current_user: User = Depends(RequireRole(["organization-admin", "org_admin"])),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Upload a logo image for the organization."""
    ext = {"image/jpeg": "jpg", "image/png": "png", "image/svg+xml": "svg"}.get(
        file.content_type or "",
    )
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="Invalid file type. Only JPEG, PNG, and SVG are supported.",
        )
    content = await file.read(MAX_LOGO_BYTES + 1)
    if len(content) > MAX_LOGO_BYTES:
        raise HTTPException(status_code=413, detail="The logo must be smaller than 2 MB.")

    tenant_id = tenant_id_or_403(current_user.tenant_id)
    stmt = select(Tenant).where(Tenant.id == tenant_id)
    res = await db.execute(stmt)
    tenant = res.scalars().first()
    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found")

    # api/v1/public.py serves this file: the login page shows it before sign-in
    filename = f"logo_{secrets.token_hex(8)}.{ext}"
    await upload_file(
        DATASETS_BUCKET, content, logo_path(tenant_id, filename), file.content_type,
    )
    logo_url = f"/api/v1/public/logo/{tenant_id}/{filename}"
    tenant.logo_url = logo_url

    # Audit log
    audit = AuditLog(
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="tenant.branding.logo_uploaded",
        resource_type="tenant",
        resource_id=str(tenant.id),
        extra_metadata={"logo_url": logo_url},
    )
    db.add(audit)

    await db.commit()
    return {"status": "success", "logo_url": logo_url}
