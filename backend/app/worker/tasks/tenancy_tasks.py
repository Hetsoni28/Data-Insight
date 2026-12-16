"""Moves an organization to its own database, or back (see services/provisioning.py)."""

import asyncio
import uuid

from app.worker.celery_app import celery_app


@celery_app.task(name="app.worker.tasks.tenancy_tasks.move_tenant")
def move_tenant_task(tenant_id: str, actor_id: str):
    from app.services.provisioning import run_move

    return asyncio.run(run_move(uuid.UUID(tenant_id), uuid.UUID(actor_id)))
