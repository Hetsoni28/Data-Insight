import enum
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


class ProviderStatus(str, enum.Enum):
    ONLINE = "online"
    OFFLINE = "offline"
    DEGRADED = "degraded"
    MAINTENANCE = "maintenance"


class AIProvider(Base):
    __tablename__ = "ai_providers"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    name: Mapped[str] = mapped_column(String, index=True, nullable=False, unique=True)
    logo_url: Mapped[str | None] = mapped_column(String, nullable=True)
    base_url: Mapped[str] = mapped_column(String, nullable=False)
    api_key_secret: Mapped[str | None] = mapped_column(
        String, nullable=True,
    )  # Will store standard string for MVP, can upgrade to Fernet later
    status: Mapped[ProviderStatus | None] = mapped_column(Enum(ProviderStatus), default=ProviderStatus.ONLINE)
    health_score: Mapped[float | None] = mapped_column(Float, default=100.0)
    latency_ms: Mapped[int | None] = mapped_column(Integer, default=0)
    is_active: Mapped[bool | None] = mapped_column(Boolean, default=True)
    environment: Mapped[str | None] = mapped_column(String, default="production")
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    models = relationship(
        "AIModel", back_populates="provider", cascade="all, delete-orphan",
    )


class ModelType(str, enum.Enum):
    CHAT = "chat"
    REASONING = "reasoning"
    EMBEDDING = "embedding"
    VISION = "vision"
    IMAGE_GEN = "image_generation"
    SPEECH_TO_TEXT = "speech_to_text"
    TEXT_TO_SPEECH = "text_to_speech"
    OCR = "ocr"
    FORECASTING = "forecasting"


class AIModel(Base):
    __tablename__ = "ai_models"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    provider_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ai_providers.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String, index=True, nullable=False)
    model_id_string: Mapped[str] = mapped_column(String, nullable=False)  # e.g. "gpt-4o"
    type: Mapped[ModelType | None] = mapped_column(Enum(ModelType), default=ModelType.CHAT)
    context_window: Mapped[int] = mapped_column(Integer, nullable=False)  # e.g. 128000
    input_cost_per_1k: Mapped[Decimal] = mapped_column(Numeric(10, 6), nullable=False)  # Cost in USD
    output_cost_per_1k: Mapped[Decimal] = mapped_column(Numeric(10, 6), nullable=False)  # Cost in USD
    quality_score: Mapped[float | None] = mapped_column(Float, default=0.0)  # 0 to 100 benchmark score
    is_active: Mapped[bool | None] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )

    provider = relationship("AIProvider", back_populates="models")
    routing_rules_primary = relationship(
        "AIRoutingRule",
        foreign_keys="AIRoutingRule.primary_model_id",
        back_populates="primary_model",
    )
    routing_rules_fallback = relationship(
        "AIRoutingRule",
        foreign_keys="AIRoutingRule.fallback_model_id",
        back_populates="fallback_model",
    )


class AIRoutingRule(Base):
    __tablename__ = "ai_routing_rules"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    task_type: Mapped[str] = mapped_column(
        String, nullable=False, unique=True,
    )  # e.g., 'default_chat', 'excel_generation', 'vision_tasks'
    primary_model_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ai_models.id", ondelete="SET NULL"),
        nullable=True,
    )
    fallback_model_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ai_models.id", ondelete="SET NULL"),
        nullable=True,
    )
    timeout_ms: Mapped[int | None] = mapped_column(Integer, default=30000)
    retry_count: Mapped[int | None] = mapped_column(Integer, default=3)
    is_active: Mapped[bool | None] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    primary_model = relationship(
        "AIModel",
        foreign_keys=[primary_model_id],
        back_populates="routing_rules_primary",
    )
    fallback_model = relationship(
        "AIModel",
        foreign_keys=[fallback_model_id],
        back_populates="routing_rules_fallback",
    )


class AIPromptTemplate(Base):
    __tablename__ = "ai_prompt_templates"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    name: Mapped[str] = mapped_column(String, nullable=False, unique=True)  # e.g. "excel_generation_v1"
    version: Mapped[int | None] = mapped_column(Integer, default=1)
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    user_prompt_template: Mapped[str] = mapped_column(Text, nullable=False)
    variables: Mapped[list[Any] | None] = mapped_column(JSONB, default=list)  # List of expected variable names
    is_active: Mapped[bool | None] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class AIUsageLog(Base):
    __tablename__ = "ai_usage_logs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False,
    )
    model_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ai_models.id", ondelete="SET NULL"),
        nullable=True,
    )
    provider_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ai_providers.id", ondelete="SET NULL"),
        nullable=True,
    )
    task_type: Mapped[str | None] = mapped_column(String, nullable=True)
    tokens_prompt: Mapped[int | None] = mapped_column(Integer, default=0)
    tokens_completion: Mapped[int | None] = mapped_column(Integer, default=0)
    tokens_total: Mapped[int | None] = mapped_column(Integer, default=0)
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 6), default=Decimal("0.000000"))
    latency_ms: Mapped[int | None] = mapped_column(Integer, default=0)
    status_code: Mapped[int | None] = mapped_column(Integer, default=200)  # 200, 429, 500 etc
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True,
    )
