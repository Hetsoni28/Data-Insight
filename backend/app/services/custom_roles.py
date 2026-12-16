"""Loading an organization's custom roles."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tenant_role import TenantRole


async def lock_custom_role(
    db: AsyncSession, role_id: uuid.UUID, tenant_id: uuid.UUID,
) -> TenantRole | None:
    """The role, locked so it cannot be deleted while somebody is being given it."""
    return await db.scalar(
        select(TenantRole)
        .where(TenantRole.id == role_id, TenantRole.tenant_id == tenant_id)
        .with_for_update(),
    )
