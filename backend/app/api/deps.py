"""FastAPI dependency injection — auth, DB session, Redis, current user."""

import uuid
from collections.abc import AsyncGenerator
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Header, Request
from jose import JWTError, jwt
from redis.asyncio import Redis
from sqlalchemy import Row, and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    ForbiddenException,
    TenantMovingException,
    UnauthorizedException,
)
from app.core.security import hash_token
from app.db.redis import get_redis_pool
from app.db.router import load_route, route_columns, route_from_row
from app.db.session import AsyncSessionLocal as SharedAsyncSessionLocal
from app.db.session import TenantRoute, current_route
from app.models.tenant import Tenant
from app.models.user import User
from app.models.user_session import UserSession
from app.repositories.user import UserRepository
from app.services.api_keys import is_data_path


# ─── Redis ────────────────────────────────────────────────────────────────────
async def get_redis() -> AsyncGenerator[Redis, None]:
    """Yield a Redis connection. Falls back gracefully if Redis is unavailable."""
    try:
        pool = await get_redis_pool()
        redis_client = Redis(connection_pool=pool)
    except Exception:
        from loguru import logger

        logger.warning("[Redis] Not available — using in-memory OTP fallback")
        redis_client = Redis.from_url(settings.REDIS_URL)

    try:
        yield redis_client
    finally:
        await redis_client.aclose()


# ─── DB Sessions (Dynamic Routing) ────────────────────────────────────────────
async def get_shared_db() -> AsyncGenerator[AsyncSession, None]:
    """Provides a scoped AsyncSession directly to the shared master database."""
    async with SharedAsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency that provides a scoped AsyncSession.

    Accounts, organizations and billing always use the shared database. Datasets,
    reports and other content use the organization's own database if it has one:
    get_current_user sets that up, see app/db/session.py.
    """
    async with SharedAsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


# ─── Current User ─────────────────────────────────────────────────────────────
# "Last active" of a device is saved at most this often, not on every request
ACTIVITY_INTERVAL = timedelta(minutes=1)


# Account changes that support access may not make for the user
SUPPORT_BLOCKED_PATHS = (
    "/api/v1/auth/mfa",
    "/api/v1/auth/sessions",
    "/api/v1/auth/logout-all",
    "/api/v1/auth/deactivate",
    "/api/v1/profile/me",
    "/api/v1/profile/sessions",
    "/api/v1/profile/data-export",
    "/api/v1/profile/delete-request",
    "/api/v1/users/me",  # also the password and the API keys
)


def _block_account_changes(request: Request) -> None:
    """Support access can look and help, but not change the user's sign-in or account."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    path = request.url.path.rstrip("/")
    if any(path == p or path.startswith(p + "/") for p in SUPPORT_BLOCKED_PATHS):
        raise ForbiddenException(
            "This is not possible while support has access to the account.",
        )


async def authenticate_token(db: AsyncSession, token: str) -> tuple[User, UserSession | None]:
    """The user of an access token, and the device session it belongs to."""
    user, device_session, _, _ = await _load_identity(db, token)
    return user, device_session


async def _load_identity(
    db: AsyncSession, token: str,
) -> tuple[User, UserSession | None, Row, str | None]:
    """The user, the device session, where the organization's content is, and
    the platform owner using the account for support (if any).

    This runs on every request, so everything is read with one query.

    Raises UnauthorizedException when the token is not valid (anymore). Used for
    normal requests and for the live-update connection.
    """
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])
        user_id: str | None = payload.get("sub")
        token_type: str | None = payload.get("type", "access")
        token_version: int = payload.get("token_version", 1)
        if not user_id:
            raise UnauthorizedException("Invalid token payload.")
        if token_type != "access":
            raise UnauthorizedException("Invalid token type for API access.")
        user_uuid = uuid.UUID(user_id)
        session_id = uuid.UUID(payload["sid"]) if payload.get("sid") else None
        actor_id: str | None = payload.get("act")
        if actor_id and not session_id:
            raise UnauthorizedException("Invalid support token.")
    except (JWTError, ValueError):
        raise UnauthorizedException("Token is invalid or has expired.")

    this_session = (
        UserSession.id == session_id
        if session_id
        else UserSession.token_hash == hash_token(token)
    )
    row = (
        await db.execute(
            select(User, UserSession, *route_columns())
            .outerjoin(UserSession, and_(UserSession.user_id == User.id, this_session))
            .outerjoin(Tenant, Tenant.id == User.tenant_id)
            .where(User.id == user_uuid),
        )
    ).first()
    if not row:
        raise UnauthorizedException("User not found.")
    user, existing_session = row.User, row.UserSession
    if not user.is_active:
        raise UnauthorizedException("Your account has been deactivated.")

    # Validate token version for instant global session revocation
    if getattr(user, "token_version", 1) != token_version:
        raise UnauthorizedException(
            "Session has expired or was revoked. Please log in again.",
        )

    # Check brute-force account lockout
    if getattr(user, "locked_until", None):
        now_utc = datetime.now(timezone.utc)
        if user.locked_until > now_utc:
            remaining_mins = max(
                1, int((user.locked_until - now_utc).total_seconds() / 60),
            )
            raise UnauthorizedException(
                f"Account is temporarily locked. Please try again in {remaining_mins} minute(s).",
            )

    # Reject devices that were signed out
    revoked = not existing_session.is_active if existing_session else bool(session_id)
    if revoked:
        raise UnauthorizedException("Session was signed out. Please log in again.")
    return user, existing_session, row, actor_id


def _use_route(request: Request, route: TenantRoute | None) -> None:
    """Send the content queries of this request to the organization's own database."""
    if route and route.read_only and is_data_path(request.url.path):
        raise TenantMovingException()
    current_route.set(route)


async def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Returns the user behind the Bearer token or API key of a request.
    Raises UnauthorizedException if token is missing, invalid, or user not found.
    """
    api_key = getattr(request.state, "api_key", None)  # verified by TenantMiddleware
    if api_key:
        user = await UserRepository(db).get_by_id(api_key.user_id)
        if not user or not user.is_active or user.tenant_id != api_key.tenant_id:
            raise UnauthorizedException("This API key is not valid.")
        request.state.session_id = None
        _use_route(request, await load_route(db, user.tenant_id))
        return user

    if not authorization or not authorization.startswith("Bearer "):
        raise UnauthorizedException("No authentication token provided.")

    token = authorization.removeprefix("Bearer ").strip()
    user, existing_session, row, actor_id = await _load_identity(db, token)
    request.state.session_id = existing_session.id if existing_session else None
    request.state.actor_id = actor_id
    if actor_id:
        _block_account_changes(request)

    # Record or touch real active user session
    try:
        now = datetime.now(timezone.utc)

        if existing_session:
            last_active = existing_session.last_active_at
            if last_active.tzinfo is None:
                last_active = last_active.replace(tzinfo=timezone.utc)
            if now - last_active >= ACTIVITY_INTERVAL:
                existing_session.last_active_at = now
                await db.commit()
        else:
            user_agent = request.headers.get("user-agent", "")
            client_ip = request.headers.get(
                "x-forwarded-for",
                request.client.host if request.client else "127.0.0.1",
            )
            if "," in client_ip:
                client_ip = client_ip.split(",")[0].strip()

            device = "Desktop"
            os_name = "Windows"
            browser_name = "Chrome"
            if user_agent:
                ua = user_agent.lower()
                if "mac" in ua:
                    os_name = "macOS"
                    device = "MacBook"
                elif "android" in ua:
                    os_name = "Android"
                    device = "Android Device"
                elif "iphone" in ua or "ios" in ua:
                    os_name = "iOS"
                    device = "iPhone"
                elif "linux" in ua:
                    os_name = "Linux"
                    device = "Linux PC"

                if "edg" in ua:
                    browser_name = "Edge"
                elif "firefox" in ua:
                    browser_name = "Firefox"
                elif "safari" in ua and "chrome" not in ua:
                    browser_name = "Safari"
                elif "chrome" in ua:
                    browser_name = "Chrome"

            new_session = UserSession(
                id=uuid.uuid4(),
                user_id=user.id,
                token_hash=hash_token(token),
                device_name=device,
                os=os_name,
                browser=browser_name,
                location="Localhost" if client_ip in ["127.0.0.1", "::1"] else "Remote",
                ip_address=client_ip or "127.0.0.1",
                user_agent=user_agent,
                is_active=True,
                expires_at=now
                + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
                last_active_at=now,
            )
            db.add(new_session)
            request.state.session_id = new_session.id
            await db.commit()
    except Exception as _exc:
        from loguru import logger
        logger.debug(f"[deps] Non-critical session tracking error (user still authenticated): {_exc}")

    _use_route(request, await route_from_row(user.tenant_id, row) if user.tenant_id else None)
    return user


async def require_owner(current_user: User = Depends(get_current_user)) -> User:
    """Requires the platform owner."""
    if not (current_user.is_owner or current_user.role == "owner"):
        from app.core.exceptions import ForbiddenException

        raise ForbiddenException("Only the platform owner can do this.")
    return current_user


async def get_current_superuser(
    current_user: User = Depends(get_current_user),
) -> User:
    """Requires the user to be a platform super-admin or owner."""
    if not (
        current_user.is_superuser
        or current_user.is_owner
        or current_user.role == "owner"
    ):
        from app.core.exceptions import ForbiddenException

        raise ForbiddenException("Super-admin or Owner access required.")
    return current_user


async def get_current_active_tenant_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """Requires the user to belong to a tenant (i.e. be fully onboarded)."""
    if not current_user.tenant_id:
        from app.core.exceptions import ForbiddenException

        raise ForbiddenException(
            "You must belong to an organization to access this resource.",
        )
    return current_user


class RequireRole:
    """Dependency that enforces RBAC.
    Checks if the user's role is within the allowed roles.
    The platform OWNER always passes — they have unrestricted access.

    The owner belongs to no organization. Endpoints that pick the organization
    themselves set ``owner_without_tenant``; the others get the usual 403.
    ``permission`` is checked as well, so a custom role can switch the action off.
    """

    def __init__(
        self,
        allowed_roles: list[str],
        *,
        owner_without_tenant: bool = False,
        permission: str | None = None,
    ):
        self.allowed_roles = allowed_roles
        self.permission = permission
        self.owner_without_tenant = owner_without_tenant

    async def __call__(self, current_user: User = Depends(get_current_user)) -> User:
        if not (current_user.is_owner and self.owner_without_tenant):
            await get_current_active_tenant_user(current_user)
        # Platform OWNER bypasses all role checks
        if current_user.is_owner:
            return current_user
        if current_user.role not in self.allowed_roles or (
            self.permission and self.permission not in current_user.permissions
        ):
            from app.core.exceptions import ForbiddenException

            raise ForbiddenException(
                "You do not have permission to perform this action.",
            )
        return current_user


get_current_org_admin = RequireRole(["org_admin"])
get_current_editor = RequireRole(["org_admin", "editor"])
get_current_manager = RequireRole(["manager", "org_admin", "owner"])
get_current_viewer = RequireRole(["viewer"])

# ─── Permission-Based RBAC ────────────────────────────────────────────────────
class RequirePermission:
    """Dependency that enforces one permission of the user's built-in or custom role."""

    def __init__(self, permission: str):
        self.permission = permission

    async def __call__(
        self, current_user: User = Depends(get_current_active_tenant_user),
    ) -> User:
        if self.permission not in current_user.permissions:
            from app.core.exceptions import ForbiddenException

            raise ForbiddenException(
                f"You do not have the required permission ({self.permission}) to perform this action.",
            )
        return current_user


# ─── Workspace Dependencies ───────────────────────────────────────────────────
async def get_workspace_id_header(
    x_workspace_id: str | None = Header(default=None, alias="x-workspace-id"),
) -> str | None:
    """Extracts the optional x-workspace-id header from requests."""
    return x_workspace_id


async def get_current_workspace(
    workspace_id: str | None = Depends(get_workspace_id_header),
    current_user: User = Depends(get_current_active_tenant_user),
    db: AsyncSession = Depends(get_db),
):
    """Validates that the workspace exists and belongs to the current user's tenant.
    Returns the Workspace object or raises Forbidden/Not Found.
    """
    if not workspace_id:
        return None

    import uuid

    try:
        ws_uuid = uuid.UUID(workspace_id)
    except ValueError:
        from app.core.exceptions import BadRequestException

        raise BadRequestException("Invalid workspace ID format.")

    from sqlalchemy import select

    from app.core.exceptions import ForbiddenException, ResourceNotFoundException
    from app.models.workspace import Workspace

    stmt = select(Workspace).where(
        Workspace.id == ws_uuid, Workspace.is_deleted == False,
    )
    workspace = (await db.execute(stmt)).scalar_one_or_none()

    if not workspace:
        raise ResourceNotFoundException("Workspace not found.")

    if workspace.tenant_id != current_user.tenant_id:
        raise ForbiddenException("You do not have access to this workspace.")

    return workspace
