"""Background tasks work on the same database as the request that started them.

The organization travels with the task as a message header. The worker looks up
its database again when the task starts, because it may have changed meanwhile.
"""

import asyncio
import uuid

from celery.signals import before_task_publish, task_postrun, task_prerun
from loguru import logger

from app.db.router import tenant_route
from app.db.session import TenantRoute, current_route

HEADER = "di_tenant_id"


@before_task_publish.connect
def add_tenant_header(headers=None, **_):
    route = current_route.get()
    if route and headers is not None:
        headers.setdefault(HEADER, str(route.tenant_id))


async def _route_of(tenant_id: uuid.UUID) -> TenantRoute | None:
    async with tenant_route(tenant_id) as route:
        return route


@task_prerun.connect
def use_tenant_database(task=None, **_):
    current_route.set(None)
    if task is None:
        return
    request = task.request
    raw = getattr(request, HEADER, None) or (request.headers or {}).get(HEADER)
    if not raw:
        return
    tenant_id = uuid.UUID(raw)
    try:
        current_route.set(asyncio.run(_route_of(tenant_id)))
    except Exception as exc:
        # Better a failed task than one that writes to the wrong database
        logger.error(f"[Worker] No database for tenant {tenant_id}: {exc}")
        current_route.set(TenantRoute(tenant_id, read_only=True))


@task_postrun.connect
def forget_tenant_database(**_):
    current_route.set(None)
