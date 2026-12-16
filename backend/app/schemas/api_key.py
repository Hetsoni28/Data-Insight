import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field


class ApiKeyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    access: Literal["read", "write"] = "read"
    expires_in_days: int | None = Field(None, ge=1, le=3650)  # None: never expires


class ApiKeyResponse(BaseModel):
    id: uuid.UUID
    name: str
    prefix: str
    is_active: bool
    scopes: list[str] = Field(default=[], exclude=True)
    expires_at: datetime | None
    last_used_at: datetime | None
    usage_count: int = 0
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def access(self) -> str:
        return "write" if {"write", "*"} & set(self.scopes) else "read"


class OrganizationApiKeyResponse(ApiKeyResponse):
    owner: str


class ApiKeyCreateResponse(ApiKeyResponse):
    raw_key: str  # Only returned once upon creation!
