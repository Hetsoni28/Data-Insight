"""The workspaces page: real counts per workspace, and no deleting a workspace that still holds work."""
import pytest

from app.models.workspace import Workspace
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    isolated,
    world,
)

pytestmark = pytest.mark.asyncio


async def test_overview_counts_what_is_in_each_workspace(client, test_db, world):
    sales = await world.dataset(world.acme, name="Sales")
    stock = await world.dataset(world.acme, name="Stock")
    sales.file_size_bytes, stock.file_size_bytes = 1_000, 500
    await world.dataset(world.beta, name="Not ours")
    empty = Workspace(tenant_id=world.acme.id, name="Empty", slug="empty",
                      created_by_id=world.users["manager"].id)
    test_db.add(empty)
    await test_db.commit()

    res = await client.get(f"{API}/workspaces/overview", headers=world.headers("viewer"))
    assert res.status_code == 200, res.text
    rows = {row["name"]: row for row in res.json()["data"]}
    assert set(rows) == {"w", "Empty"}
    assert rows["w"]["datasets"] == 2
    assert rows["w"]["storage_bytes"] == 1_500
    assert rows["w"]["last_change"] is not None
    assert rows["Empty"]["datasets"] == rows["Empty"]["reports"] == 0
    assert rows["Empty"]["created_by"] == "manager"


async def test_a_workspace_with_work_in_it_cannot_be_deleted(client, test_db, world):
    await world.dataset(world.acme)
    res = await client.delete(f"{API}/workspaces/{world.workspace.id}", headers=world.headers("org_admin"))
    assert res.status_code == 409
    assert "Delete them first" in res.text
    await test_db.refresh(world.workspace)
    assert world.workspace.is_deleted is False


async def test_an_empty_workspace_can_be_deleted_by_an_admin_only(client, test_db, world):
    empty = Workspace(tenant_id=world.acme.id, name="Empty", slug="empty")
    test_db.add(empty)
    await test_db.commit()

    res = await client.delete(f"{API}/workspaces/{empty.id}", headers=world.headers("manager"))
    assert res.status_code == 403
    res = await client.delete(f"{API}/workspaces/{empty.id}", headers=world.headers("org_admin"))
    assert res.status_code == 204
    await test_db.commit()  # the app's get_db commits when the request ends
    names = [row["name"] for row in (await client.get(
        f"{API}/workspaces/overview", headers=world.headers("org_admin"),
    )).json()["data"]]
    assert names == ["w"]


async def test_dashboard_chart_covers_the_last_30_days_with_today(client, test_db, world):
    from datetime import datetime, timezone

    from app.models.report import Report

    ds = await world.dataset(world.acme)
    test_db.add(Report(
        tenant_id=world.acme.id, workspace_id=world.workspace.id, dataset_id=ds.id,
        created_by_id=world.users["org_admin"].id, title="Today", report_type="excel", status="ready",
    ))
    await test_db.commit()

    res = await client.get(f"{API}/tenant-dashboard/charts", headers=world.headers("viewer"))
    assert res.status_code == 200, res.text
    days = res.json()["data"]
    assert len(days) == 30
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    assert days[-1]["full_date"] == today
    assert days[-1]["reports"] == 1
