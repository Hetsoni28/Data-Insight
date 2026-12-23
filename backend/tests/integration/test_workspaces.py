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


async def test_dashboard_numbers_count_what_is_new_in_30_days(client, test_db, world):
    from datetime import datetime, timedelta, timezone

    old = await world.dataset(world.acme, name="Old")
    await world.dataset(world.acme, name="New")
    old.created_at = datetime.now(timezone.utc) - timedelta(days=40)
    await test_db.commit()

    res = await client.get(f"{API}/tenant-dashboard/kpis", headers=world.headers("viewer"))
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert data["datasets"]["total"] == 2
    assert data["datasets"]["new_30d"] == 1
    assert data["reports"]["new_30d"] == 0
    assert data["ai_requests"]["previous_30d"] == 0


async def test_workspace_stats_count_real_ai_requests(client, test_db, world):
    from app.models.ai_token_usage import AITokenUsage
    from app.models.report import Report

    ds = await world.dataset(world.acme)
    test_db.add(Report(
        tenant_id=world.acme.id, workspace_id=world.workspace.id, dataset_id=ds.id,
        created_by_id=world.users["org_admin"].id, title="R", report_type="excel", status="ready",
    ))
    test_db.add(AITokenUsage(
        tenant_id=world.acme.id, user_id=world.users["analyst"].id, dataset_id=ds.id,
        model="m", prompt_tokens=1, completion_tokens=1, total_tokens=2, feature="copilot_chat",
    ))
    await test_db.commit()

    res = await client.get(f"{API}/workspaces/{world.workspace.id}/stats", headers=world.headers("viewer"))
    assert res.status_code == 200, res.text
    stats = res.json()
    assert stats["reports_count"] == 1
    assert stats["ai_analyses_count"] == 1  # one AI request, not a copy of the reports


async def test_home_numbers_follow_the_open_workspace(client, test_db, world):
    other = Workspace(tenant_id=world.acme.id, name="Other", slug="other")
    test_db.add(other)
    await test_db.commit()
    await world.dataset(world.acme, name="Here", data_quality_score=91)
    there = await world.dataset(world.acme, name="There")
    there.workspace_id = other.id
    await test_db.commit()

    in_here = {**world.headers("viewer"), "x-workspace-id": str(world.workspace.id)}
    data = (await client.get(f"{API}/tenant-dashboard/kpis", headers=in_here)).json()["data"]
    assert data["datasets"]["total"] == 1
    assert "productivity_score" not in data and "data_quality_score" not in data
    rows = (await client.get(f"{API}/tenant-dashboard/datasets", headers=in_here)).json()["data"]
    assert [(r["name"], r["quality"]) for r in rows] == [("Here", 91)]

    # Without an open workspace it counts the whole organization
    data = (await client.get(f"{API}/tenant-dashboard/kpis", headers=world.headers("viewer"))).json()["data"]
    assert data["datasets"]["total"] == 2
