import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class WebhookBase(BaseModel):
    name: str
    url: str
    events: list[str]


class WebhookCreate(WebhookBase):
    pass


class WebhookResponse(WebhookBase):
    id: uuid.UUID
    tenant_id: uuid.UUID
    is_active: bool
    created_at: datetime
    last_triggered_at: datetime | None

    model_config = ConfigDict(from_attributes=True)
