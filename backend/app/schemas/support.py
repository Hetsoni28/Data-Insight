from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.support import TicketPriority, TicketStatus


class SupportTicketCreate(BaseModel):
    subject: str = Field(min_length=1, max_length=255)
    description: str = Field(min_length=1, max_length=10_000)
    priority: TicketPriority = TicketPriority.MEDIUM
    category: str | None = Field(None, max_length=100)
    tags: list[str] = []
    tenant_id: UUID | None = None  # only the platform owner can choose it


class SupportTicketUpdate(BaseModel):
    subject: str | None = Field(None, min_length=1, max_length=255)
    description: str | None = Field(None, min_length=1, max_length=10_000)
    status: TicketStatus | None = None
    priority: TicketPriority | None = None
    category: str | None = Field(None, max_length=100)
    tags: list[str] | None = None
    assigned_to_id: UUID | None = None


IncidentStatus = Literal["investigating", "identified", "monitoring", "resolved"]
IncidentSeverity = Literal["minor", "major", "critical"]


class PlatformIncidentCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = Field(min_length=1, max_length=10_000)
    status: IncidentStatus = "investigating"
    severity: IncidentSeverity = "minor"


class PlatformIncidentUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=255)
    description: str | None = Field(None, min_length=1, max_length=10_000)
    status: IncidentStatus | None = None
    severity: IncidentSeverity | None = None
