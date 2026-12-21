from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.models.feature_flag import FeatureFlag
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.platform_stats import iso, utc_now

router = APIRouter()


def _flag_out(flag: FeatureFlag) -> dict:
    return {
        "id": str(flag.id),
        "key": flag.key,
        "name": flag.name,
        "description": flag.description,
        "is_enabled": flag.is_enabled,
        "environment": flag.environment,
        "updated_at": iso(flag.updated_at),
    }


@router.get("")
async def get_features(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
) -> Any:
    flags = (await db.scalars(select(FeatureFlag).order_by(FeatureFlag.name))).all()
    return {"data": [_flag_out(flag) for flag in flags]}


class FeatureFlagCreate(BaseModel):
    key: str = Field(min_length=2, max_length=100, pattern=r"^[a-z0-9][a-z0-9_.-]*$")
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    environment: str = Field(default="production", max_length=50)


@router.post("", status_code=201)
async def create_feature_flag(
    payload: FeatureFlagCreate,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
) -> Any:
    if await db.scalar(select(FeatureFlag.id).where(FeatureFlag.key == payload.key)):
        raise HTTPException(status_code=409, detail="A flag with this key already exists.")
    flag = FeatureFlag(**payload.model_dump(), is_enabled=False)
    db.add(flag)
    await AuditService.log(
        db, "feature.create", user_id=owner.id, tenant_id=owner.tenant_id,
        resource_type="feature_flag", resource_id=payload.key,
    )
    await db.commit()
    await db.refresh(flag)
    return _flag_out(flag)


class ToggleFeatureRequest(BaseModel):
    is_enabled: bool


@router.patch("/{key}/toggle")
async def toggle_feature(
    key: str,
    payload: ToggleFeatureRequest,
    db: AsyncSession = Depends(get_db),
    owner: User = Depends(require_owner),
) -> Any:
    flag = await db.scalar(select(FeatureFlag).where(FeatureFlag.key == key))
    if not flag:
        raise HTTPException(status_code=404, detail="Feature flag not found")
    flag.is_enabled = payload.is_enabled
    flag.updated_at = utc_now()
    await AuditService.log(
        db, "feature.toggle", user_id=owner.id, tenant_id=owner.tenant_id,
        resource_type="feature_flag", resource_id=key,
        extra_metadata={"is_enabled": payload.is_enabled},
    )
    await db.commit()
    await db.refresh(flag)
    return _flag_out(flag)
