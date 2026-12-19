import json
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from loguru import logger
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RequirePermission, get_current_workspace, get_db
from app.db.redis import get_redis_pool
from app.models.user import User
from app.models.user_profile import UserProfile
from app.models.workspace import Workspace
from app.schemas.viewer_analytics import (
    ViewerAnalyticsAIChatRequest,
    ViewerAnalyticsAIChatResponse,
    ViewerAnalyticsAnomaliesResponse,
    ViewerAnalyticsComparisonsResponse,
    ViewerAnalyticsDataQualityResponse,
    ViewerAnalyticsForecastResponse,
    ViewerAnalyticsInsightsResponse,
    ViewerAnalyticsKpisResponse,
    ViewerAnalyticsPerformanceResponse,
    ViewerAnalyticsSavedView,
    ViewerAnalyticsSavedViewCreate,
    ViewerAnalyticsSavedViewsResponse,
    ViewerAnalyticsTrendsResponse,
)
from app.services.tenant_analytics import TenantAnalyticsService

router = APIRouter(prefix="/tenant-analytics", tags=["Tenant Analytics"])

CACHE_SECONDS = 300


def _id(workspace: Workspace | None) -> uuid.UUID | None:
    return workspace.id if workspace else None


async def _cached(
    user: User,
    workspace: Workspace | None,
    name: str,
    calculate: Callable[[], Awaitable[dict[str, Any]]],
) -> dict[str, Any]:
    """Return the stored result, or calculate and store it. Works without Redis too."""
    key = f"tenant:{user.tenant_id}:analytics:v2:{_id(workspace) or 'all'}:{name}"
    redis = None
    try:
        redis = Redis(connection_pool=await get_redis_pool())
        if cached := await redis.get(key):
            return json.loads(cached)
    except Exception as exc:
        logger.debug(f"[Analytics] Cache not read: {exc}")

    result = await calculate()
    if redis:
        try:
            await redis.setex(key, CACHE_SECONDS, json.dumps(result))
        except Exception as exc:
            logger.debug(f"[Analytics] Cache not written: {exc}")
    return result


@router.get("/kpis", response_model=ViewerAnalyticsKpisResponse)
async def get_kpis(
    dataset_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await _cached(
        current_user, workspace, f"kpis:{dataset_id or 'all'}",
        lambda: service.get_kpis(current_user, dataset_id),
    )


@router.get("/trends", response_model=ViewerAnalyticsTrendsResponse)
async def get_trends(
    dataset_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await _cached(
        current_user, workspace, f"trends:{dataset_id or 'all'}",
        lambda: service.get_trends(current_user, dataset_id),
    )


@router.get("/performance", response_model=ViewerAnalyticsPerformanceResponse)
async def get_performance(
    dataset_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await _cached(
        current_user, workspace, f"performance:{dataset_id or 'all'}",
        lambda: service.get_performance(current_user, dataset_id),
    )


@router.get("/anomalies", response_model=ViewerAnalyticsAnomaliesResponse)
async def get_anomalies(
    dataset_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await _cached(
        current_user, workspace, f"anomalies:{dataset_id or 'all'}",
        lambda: service.get_anomalies(current_user, dataset_id),
    )


@router.get("/data-quality", response_model=ViewerAnalyticsDataQualityResponse)
async def get_data_quality(
    dataset_id: uuid.UUID | None = Query(None),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await service.get_data_quality(current_user, dataset_id)


@router.get("/comparisons", response_model=ViewerAnalyticsComparisonsResponse)
async def get_comparisons(
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await service.get_comparisons(current_user)


@router.get("/forecast", response_model=ViewerAnalyticsForecastResponse)
async def get_forecast(
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await service.get_forecast(current_user)


@router.get("/ai-insights", response_model=ViewerAnalyticsInsightsResponse)
async def get_ai_insights(
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return await _cached(
        current_user, workspace, "ai-insights",
        lambda: service.get_ai_insights(current_user),
    )


@router.post("/ai/chat", response_model=ViewerAnalyticsAIChatResponse)
async def chat_ai(
    req: ViewerAnalyticsAIChatRequest,
    current_user: User = Depends(RequirePermission("AI_CHAT")),
    workspace: Workspace | None = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    service = TenantAnalyticsService(db, _id(workspace))
    return {"response": await service.chat_ai(current_user, req.message, req.context)}


# Saved Views (stored in the user's profile preferences)
SAVED_VIEWS_KEY = "saved_analytics_views"
MAX_SAVED_VIEWS = 50


async def _profile(db: AsyncSession, user: User) -> UserProfile | None:
    return (
        await db.execute(select(UserProfile).where(UserProfile.user_id == user.id))
    ).scalars().first()


async def _profile_or_new(db: AsyncSession, user: User) -> UserProfile:
    """The user's profile, created when they have none yet."""
    profile = await _profile(db, user)
    if profile is None:
        profile = UserProfile(user_id=user.id, preferences={})
        db.add(profile)
    return profile


def _views(profile: UserProfile | None) -> list[dict]:
    prefs = (profile.preferences if profile else None) or {}
    views = prefs.get(SAVED_VIEWS_KEY) or []
    return [v for v in views if isinstance(v, dict) and v.get("id")]


def _store_views(profile: UserProfile, views: list[dict]) -> None:
    # A new dict, so the JSON column is seen as changed
    profile.preferences = {**(profile.preferences or {}), SAVED_VIEWS_KEY: views}


@router.get("/saved-views", response_model=ViewerAnalyticsSavedViewsResponse)
async def get_saved_views(
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    db: AsyncSession = Depends(get_db),
):
    return {"views": _views(await _profile(db, current_user))}


@router.post("/saved-views", response_model=ViewerAnalyticsSavedView)
async def create_saved_view(
    view_in: ViewerAnalyticsSavedViewCreate,
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    db: AsyncSession = Depends(get_db),
):
    name = (view_in.name or "").strip()
    if not name:
        raise HTTPException(status_code=422, detail="Give the view a name")
    profile = await _profile_or_new(db, current_user)
    views = _views(profile)
    if len(views) >= MAX_SAVED_VIEWS:
        raise HTTPException(status_code=400, detail=f"You can keep up to {MAX_SAVED_VIEWS} saved views")
    new_view = {
        "id": str(uuid.uuid4()),
        "name": name[:120],
        "filters": view_in.filters,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _store_views(profile, [*views, new_view])
    await db.commit()
    return new_view


@router.delete("/saved-views/{view_id}")
async def delete_saved_view(
    view_id: str = Path(...),
    current_user: User = Depends(RequirePermission("DATASET_VIEW")),
    db: AsyncSession = Depends(get_db),
):
    profile = await _profile(db, current_user)
    views = _views(profile)
    remaining = [v for v in views if v["id"] != view_id]
    if not profile or len(remaining) == len(views):
        raise HTTPException(status_code=404, detail="Saved view not found")
    _store_views(profile, remaining)
    await db.commit()
    return {"status": "success"}
