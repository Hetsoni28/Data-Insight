"""TenantRepository — queries for the Tenant model."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tenant import PlanType, Tenant
from app.repositories.base import BaseRepository


class TenantRepository(BaseRepository[Tenant]):
    def __init__(self, session: AsyncSession):
        super().__init__(Tenant, session)

    async def get_by_slug(self, slug: str) -> Tenant | None:
        stmt = select(Tenant).where(Tenant.slug == slug, Tenant.is_deleted == False)
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def get_by_domain(self, domain: str) -> Tenant | None:
        stmt = select(Tenant).where(Tenant.domain == domain, Tenant.is_deleted == False)
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def create(
        self,
        name: str,
        slug: str,
        plan: PlanType = PlanType.starter,
        **kwargs,
    ) -> Tenant:
        from app.services.entitlements import apply_plan, next_quota_reset

        tenant = Tenant(
            name=name, slug=slug, quota_reset_at=next_quota_reset(), **kwargs,
        )
        apply_plan(tenant, plan)
        return await self.save(tenant)

    async def soft_delete(self, tenant: Tenant) -> Tenant:
        from datetime import datetime, timezone

        tenant.is_deleted = True
        tenant.deleted_at = datetime.now(timezone.utc)
        return await self.save(tenant)
