import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.permissions.roles import CUSTOM_ROLE_BASES, clean_custom_permissions


class TenantRole(Base):
    __tablename__ = "tenant_roles"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
    )

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # {"base_role": "analyst", "allowed": ["DATASET_UPLOAD", ...]}, see permissions/roles.py
    permissions: Mapped[dict] = mapped_column(JSONB, default=dict)

    is_system: Mapped[bool] = mapped_column(Boolean, default=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    @property
    def base_role(self) -> str:
        """The built-in role this one restricts. Roles saved without one can only view."""
        base = (self.permissions or {}).get("base_role")
        return base if base in CUSTOM_ROLE_BASES else "viewer"

    @property
    def allowed_permissions(self) -> list[str]:
        return clean_custom_permissions(
            self.base_role, (self.permissions or {}).get("allowed"),
        )
