import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_shared_db
from app.core.storage import DATASETS_BUCKET, download_file_bytes
from app.models.tenant import Tenant

router = APIRouter()

LOGO_NAME = re.compile(r"^logo_[0-9a-f]{16}\.(png|jpg|svg)$")
LOGO_TYPES = {"png": "image/png", "jpg": "image/jpeg", "svg": "image/svg+xml"}


def logo_path(tenant_id: uuid.UUID, filename: str) -> str:
    return f"{tenant_id}/branding/{filename}"


@router.get("/logo/{tenant_id}/{filename}", summary="Organization logo")
async def get_logo(tenant_id: uuid.UUID, filename: str):
    """Logos are public: they are shown on the login page."""
    match = LOGO_NAME.match(filename)
    if not match:
        raise HTTPException(status_code=404, detail="Logo not found")
    try:
        content = await download_file_bytes(
            DATASETS_BUCKET, logo_path(tenant_id, filename),
        )
    except Exception:
        raise HTTPException(status_code=404, detail="Logo not found")
    return Response(
        content,
        media_type=LOGO_TYPES[match.group(1)],
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            # An SVG can contain scripts: never let them run
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
    )


@router.get("/tenant-branding")
async def get_tenant_branding(domain: str, db: AsyncSession = Depends(get_shared_db)):
    """Public endpoint to fetch a tenant's branding configuration based on their custom domain.
    Used by the frontend middleware/providers to dynamically inject CSS themes before login.
    """
    stmt = select(Tenant).where(
        Tenant.custom_domain == domain,
        Tenant.custom_domain_status == "verified",
        Tenant.is_deleted == False,
    )
    result = await db.execute(stmt)
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(status_code=404, detail="Tenant not found for this domain")

    return {
        "id": str(tenant.id),
        "name": tenant.name,
        "slug": tenant.slug,
        "logo_url": tenant.logo_url,
        "white_label_config": tenant.white_label_config or {},
    }
