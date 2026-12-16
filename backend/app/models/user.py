import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.db.session import Base
from app.permissions.roles import PERMISSION_CATALOG, permissions_of


class UserRole:
    """Role constants — stored as plain strings in DB."""

    owner = "owner"  # Platform god — seeded only, never registerable
    org_admin = "org_admin"  # Auto-assigned when creating an org
    manager = "manager"  # Assigned via invitation only
    analyst = "analyst"  # Assigned via invitation only
    viewer = "viewer"  # Default for individual registrations

    ALL = [owner, org_admin, manager, analyst, viewer]
    INVITABLE = [manager, analyst, viewer]  # Org admin can assign these

    # Roles each role may hand out through an invitation. `owner` is never included.
    INVITABLE_BY = {
        owner: [org_admin, manager, analyst, viewer],
        org_admin: [org_admin, manager, analyst, viewer],
        manager: [analyst, viewer],
    }

    # Roles the public "request access" form may ask for ("tenant_admin" is the
    # value that form sends for Organization Admin).
    REQUESTABLE = [org_admin, "tenant_admin", manager, analyst, viewer]

    @classmethod
    def can_invite(cls, inviter_role: str, invited_role: str) -> bool:
        return invited_role in cls.INVITABLE_BY.get(inviter_role, [])


class AccountType:
    """Account type — individual or organization."""

    individual = "individual"
    organization = "organization"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
    )

    # Tenant link (null until user is onboarded to an org)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tenants.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False,
    )
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    employee_id: Mapped[str | None] = mapped_column(
        String(50), nullable=True, index=True,
    )
    department: Mapped[str | None] = mapped_column(
        String(100), nullable=True, index=True,
    )
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    location: Mapped[str | None] = mapped_column(String(100), nullable=True)

    # RBAC
    role: Mapped[str] = mapped_column(
        String(50), default=UserRole.viewer, nullable=False,
    )
    # Custom role of the organization. `role` then holds its base role.
    custom_role_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tenant_roles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    account_type: Mapped[str] = mapped_column(
        String(50), default=AccountType.individual, nullable=False,
    )

    # Flags
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False)
    is_owner: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    email_verification_token: Mapped[str | None] = mapped_column(
        String(255), nullable=True,
    )
    password_reset_token: Mapped[str | None] = mapped_column(String(255), nullable=True)
    password_reset_expires: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    notification_preferences: Mapped[dict | None] = mapped_column(
        JSONB,
        nullable=True,
        default=lambda: {
            "email_notifications": True,
            "slack_notifications": False,
            "push_notifications": True,
        },
    )

    # Security & Enterprise Auth
    token_version: Mapped[int] = mapped_column(default=1, nullable=False)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mfa_secret: Mapped[str | None] = mapped_column(String(255), nullable=True)
    mfa_recovery_codes: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    failed_login_attempts: Mapped[int] = mapped_column(default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Relationships
    custom_role: Mapped["TenantRole | None"] = relationship("TenantRole", lazy="selectin")  # type: ignore[name-defined]
    tenant: Mapped["Tenant"] = relationship("Tenant", back_populates="users", lazy="noload")  # type: ignore[name-defined]
    sessions: Mapped[list["UserSession"]] = relationship("UserSession", back_populates="user", cascade="all, delete-orphan", lazy="noload")  # type: ignore[name-defined]
    refresh_tokens: Mapped[list["RefreshToken"]] = relationship("RefreshToken", back_populates="user", cascade="all, delete-orphan", lazy="noload")  # type: ignore[name-defined]
    login_history: Mapped[list["LoginHistory"]] = relationship("LoginHistory", back_populates="user", cascade="all, delete-orphan", lazy="noload")  # type: ignore[name-defined]

    @validates("role")
    def _drop_custom_role(self, _key: str, value: str) -> str:
        """A new built-in role replaces the custom one, so set custom_role after role."""
        if self.custom_role_id is not None:
            self.custom_role_id = None
            self.custom_role = None
        return value

    def assign_custom_role(self, custom_role: "TenantRole") -> None:  # type: ignore[name-defined]
        self.role = custom_role.base_role
        self.custom_role_id = custom_role.id
        self.custom_role = custom_role

    @property
    def permissions(self) -> list[str]:
        """What this user may do, in catalog order."""
        allowed = permissions_of(self)
        return [p for p in PERMISSION_CATALOG if p in allowed]

    @property
    def custom_role_name(self) -> str | None:
        return self.custom_role.name if self.custom_role_id and self.custom_role else None
