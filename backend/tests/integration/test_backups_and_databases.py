"""Backups, and organizations whose content is in their own database."""
import asyncio
import io
import json
import os
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import create_async_engine

from app.core import storage
from app.db import router
from app.db.content import tables_in
from app.db.dedicated_schema import ensure_schema
from app.db.session import current_route
from app.main import app
from app.models.chat import ChatMessage, ChatSession
from app.models.dataset import Dataset
from app.models.dataset_share_link import DatasetShareLink
from app.models.rental_contract import RentalContract
from app.models.storage import StorageBackup
from app.models.user import User
from app.services import backups, provisioning
from app.services.tenant_content import count_rows
from app.worker import routing
from app.worker.tasks import backup_tasks, schedule_tasks, tenancy_tasks
from tests.conftest import test_engine
from tests.helpers import present
from tests.integration.test_feature_fixes import (  # noqa: F401  (fixtures)
    CSV,
    in_workspace,
    new_report,
    owner_headers,
    sales,
)
from tests.integration.test_honest_features import (  # noqa: F401  (fixtures)
    dispatched,
    new_schedule,
)
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    TestSessionLocal,
    isolated,
    world,
    write_upload,
)

pytestmark = pytest.mark.asyncio

BACKUPS = f"{API}/owner/storage/backups"


@pytest.fixture(autouse=True)
def test_databases(monkeypatch):
    """Use the test database as the shared one, and do not wait during moves."""
    monkeypatch.setattr(router, "SharedAsyncSessionLocal", TestSessionLocal)
    for module in (provisioning, backups):
        monkeypatch.setattr(module, "AsyncSessionLocal", TestSessionLocal)
        monkeypatch.setattr(module, "shared_engine", test_engine)
    monkeypatch.setattr("app.db.session.engine", test_engine)
    monkeypatch.setattr(provisioning, "SETTLE_SECONDS", 0)


@pytest.fixture(autouse=True)
def jobs(monkeypatch):
    """Collect background jobs instead of sending them to a queue."""
    found = []
    for module, name in (
        (tenancy_tasks, "move_tenant_task"),
        (backup_tasks, "run_backup_task"),
        (backup_tasks, "restore_backup_task"),
    ):
        task = getattr(module, name)
        monkeypatch.setattr(task, "delay", lambda *a, n=name: found.append((n, *a)))
    return found


@pytest_asyncio.fixture
async def own_database(tmp_path):
    """The address of an empty database, and a way to look into it."""
    url = f"sqlite+aiosqlite:///{(tmp_path / 'own.db').as_posix()}"
    engine = create_async_engine(url)
    yield SimpleNamespace(url=url, engine=engine)
    await engine.dispose()
    await router.db_router.dispose_all()


@pytest_asyncio.fixture
async def move(test_db, world, own_database):
    """Moves an organization to its own database, or back."""

    async def run(url=None):
        tenant = world.acme
        if tenant.db_connection_type != "dedicated":
            await provisioning.save_dedicated_database(
                test_db, tenant, url or own_database.url,
            )
        await provisioning.start_move(test_db, tenant, uuid.uuid4())
        result = await provisioning.run_move(tenant.id, uuid.uuid4())
        test_db.expunge_all()  # the same rows are somewhere else now
        test_db.add_all([tenant, world.beta, *world.users.values()])
        await test_db.refresh(tenant)
        return result

    return run


async def rows_in(engine, tenant) -> dict:
    async with engine.connect() as conn:
        return dict(+(await count_rows(conn, tenant.id)))


# ─── Own database ─────────────────────────────────────────────────────────────


async def test_content_moves_to_its_own_database_and_back(
    test_db, world, sales, new_report, move, own_database,
):
    analyst = world.users["analyst"]
    newer = await world.dataset(world.acme, name="v2", parent_dataset_id=sales.id)
    await world.dataset(world.beta, name="other organization")
    await new_report()
    chat = ChatSession(tenant_id=world.acme.id, user_id=analyst.id, title="Chat")
    test_db.add(chat)
    await test_db.flush()
    test_db.add(ChatMessage(session_id=chat.id, role="user", content="Hello"))
    await test_db.commit()
    before = await rows_in(test_engine, world.acme)
    assert before == {"datasets": 2, "reports": 1, "chat_sessions": 1, "chat_messages": 1}

    assert await move() == "ready", world.acme.provisioning_error
    assert world.acme.db_connection_type == "dedicated"
    assert await rows_in(own_database.engine, world.acme) == before
    assert await rows_in(test_engine, world.acme) == {}
    assert await rows_in(test_engine, world.beta) == {"datasets": 1}

    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        assert present(await db.get(Dataset, newer.id)).parent_dataset_id == sales.id

    assert await move() == "none", world.acme.provisioning_error
    assert world.acme.db_connection_type == "shared"
    assert world.acme.dedicated_db_url is None
    assert await rows_in(test_engine, world.acme) == before


async def test_members_work_in_their_own_database(
    client, test_db, world, sales, move, own_database, in_workspace, owner_headers,
):
    assert await move() == "ready"
    admin = in_workspace("org_admin")

    res = await client.get(f"{API}/tenant-datasets/", headers=admin)
    assert res.status_code == 200, res.text
    assert [(d["name"], d["owner"]["email"]) for d in res.json()["data"]] == [
        ("Sales", "org_admin@acme.com"),
    ]

    # Written to the own database, while the account data stays shared
    res = await client.post(
        f"{API}/share-links", headers=admin, json={"dataset_id": str(sales.id)},
    )
    assert res.status_code == 200, res.text
    assert (await rows_in(own_database.engine, world.acme))["dataset_share_links"] == 1
    assert await rows_in(test_engine, world.acme) == {}

    # Nobody is signed in on the share page
    token = res.json()["data"]["token"]
    res = await client.get(f"{API}/share-links/{token}")
    assert res.status_code == 200, res.text
    assert res.json()["data"]["dataset_name"] == "Sales"
    assert (await client.get(f"{API}/share-links/unknown")).status_code == 404

    # The other organization sees nothing of it, the platform owner's count is right
    res = await client.get(f"{API}/admin/tenants", headers=owner_headers)
    counts = {t["name"]: t["datasets_count"] for t in res.json()["data"]}
    assert counts == {"Acme": 1, "Beta": 0}


@pytest.mark.parametrize("used_by_us", [True, False])
async def test_a_database_with_other_data_is_refused(
    test_db, world, sales, move, tmp_path, used_by_us,
):
    url = f"sqlite+aiosqlite:///{(tmp_path / 'used.db').as_posix()}"
    engine = create_async_engine(url)
    if used_by_us:
        from app.db.dedicated_schema import claim_database

        await claim_database(engine, world.beta.id)
    else:
        await ensure_schema(engine)  # tables, but not prepared by us
    await engine.dispose()

    before = await rows_in(test_engine, world.acme)
    assert await move(url) == "failed"
    assert world.acme.provisioning_status == "failed"
    assert ("another organization" if used_by_us else "not empty") in (
        world.acme.provisioning_error
    )
    assert world.acme.db_connection_type == "shared"
    assert await rows_in(test_engine, world.acme) == before


async def test_content_cannot_change_during_a_move(
    client, test_db, world, sales, own_database, in_workspace,
):
    await provisioning.save_dedicated_database(test_db, world.acme, own_database.url)
    await provisioning.start_move(test_db, world.acme, uuid.uuid4())

    res = await client.get(f"{API}/tenant-datasets/", headers=in_workspace("analyst"))
    assert res.status_code == 503
    assert "being moved" in res.json()["message"]
    res = await client.get(f"{API}/auth/me", headers=world.headers("analyst"))
    assert res.status_code == 200  # everything else keeps working

    with pytest.raises(ValueError, match="being moved"):
        await provisioning.start_move(test_db, world.acme, uuid.uuid4())

    # A cancelled move is never switched over
    await provisioning.cancel_move(test_db, world.acme)
    await provisioning.run_move(world.acme.id, uuid.uuid4())
    await test_db.refresh(world.acme)
    assert world.acme.db_connection_type == "shared"
    res = await client.get(f"{API}/tenant-datasets/", headers=in_workspace("analyst"))
    assert res.status_code == 200


async def test_a_move_waits_for_running_work(test_db, world, sales, own_database, jobs):
    sales.status = "profiling"
    sales.updated_at = datetime.now(timezone.utc)
    await provisioning.save_dedicated_database(test_db, world.acme, own_database.url)
    with pytest.raises(ValueError, match="being processed"):
        await provisioning.start_move(test_db, world.acme, uuid.uuid4())
    assert jobs == []


async def test_a_database_in_use_cannot_be_forgotten(client, test_db, world, sales, move):
    assert await move() == "ready"
    world.acme.plan = "enterprise"
    await test_db.commit()
    res = await client.put(
        f"{API}/tenants/me/database",
        headers=world.headers("org_admin"),
        json={"db_connection_type": "shared"},
    )
    assert res.status_code == 409
    await test_db.refresh(world.acme)
    assert world.acme.dedicated_db_url


async def test_a_move_needs_a_saved_connection(client, world, owner_headers, jobs):
    res = await client.post(
        f"{API}/owner/billing/{world.beta.id}/provision/start", headers=owner_headers,
    )
    assert res.status_code == 400
    assert "Save a database connection first" in res.text
    assert jobs == []


async def test_owner_starts_the_move(
    client, test_db, world, sales, own_database, owner_headers, jobs,
):
    url = f"{API}/owner/billing/{world.acme.id}"
    await provisioning.save_dedicated_database(test_db, world.acme, own_database.url)
    res = await client.post(
        f"{url}/provision/start", headers=world.headers("org_admin"),
    )
    assert res.status_code == 403
    res = await client.post(f"{url}/provision/start", headers=owner_headers)
    assert res.status_code == 202, res.text
    assert [job[:2] for job in jobs] == [("move_tenant_task", str(world.acme.id))]

    res = await client.get(f"{url}/provisioning-status", headers=owner_headers)
    assert res.json()["provisioning_status"] == "migrating"
    assert "own.db" not in res.text


async def test_deleting_a_member_empties_references_in_the_own_database(
    client, test_db, world, sales, move, owner_headers,
):
    viewer = world.users["viewer"]
    mine = await world.dataset(world.acme, name="Mine")
    mine.uploaded_by_id = viewer.id
    test_db.add(ChatSession(tenant_id=world.acme.id, user_id=viewer.id, title="Private"))
    await test_db.commit()
    assert await move() == "ready"

    res = await client.delete(f"{API}/users/{viewer.id}/revoke", headers=owner_headers)
    assert res.status_code == 200, res.text
    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        assert present(await db.get(Dataset, mine.id)).uploaded_by_id is None
        assert await db.scalar(select(func.count(ChatSession.id))) == 0


async def test_one_statement_never_mixes_two_databases(world, sales, move):
    assert await move() == "ready"
    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        with pytest.raises(RuntimeError, match="together"):
            await db.execute(
                select(Dataset, User).join(User, User.id == Dataset.uploaded_by_id),
            )
    assert tables_in(select(func.count()).where(Dataset.name == "x")) == {"datasets"}
    inner = select(Dataset.id).where(Dataset.name == "x").subquery()
    assert tables_in(select(func.count(inner.c.id))) == {"datasets"}


async def test_schedules_and_worker_use_the_own_database(
    test_db, world, sales, new_schedule, dispatched, move, own_database, monkeypatch,
):
    await new_schedule(sales)
    assert await move() == "ready"

    await schedule_tasks._process_schedules_async()
    assert len(dispatched) == 1
    assert (await rows_in(own_database.engine, world.acme))["reports"] == 1
    assert await rows_in(test_engine, world.acme) == {}

    # The organization travels with a background job
    headers = {}
    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        routing.add_tenant_header(headers=headers)
    assert headers == {routing.HEADER: str(world.acme.id)}

    request = SimpleNamespace(headers=None, **headers)

    def start_task():
        routing.use_tenant_database(task=SimpleNamespace(request=request))
        return current_route.get()

    route = present(await asyncio.to_thread(start_task))
    assert route.tenant_id == world.acme.id
    assert str(present(route.engine).url) == own_database.url


# ─── Backups ──────────────────────────────────────────────────────────────────


async def backup_now(test_db, world, name="Backup") -> StorageBackup:
    backup_id = await backups.create_backup(world.acme.id, name=name)
    backup = await test_db.get(StorageBackup, backup_id)
    await test_db.refresh(backup)
    return backup


@pytest.mark.parametrize("own", [False, True])
async def test_restoring_a_backup(test_db, world, sales, move, own):
    link = DatasetShareLink(dataset_id=sales.id, tenant_id=world.acme.id)
    viewer = world.users["viewer"]
    test_db.add_all(
        [link, ChatSession(tenant_id=world.acme.id, user_id=viewer.id, title="Old")],
    )
    await test_db.commit()
    if own:
        assert await move() == "ready"
    backup = await backup_now(test_db, world)
    assert backup.status == "completed", backup.error_message
    assert present(backup.details)["files"] == 1

    # Damage: changed, deleted, file gone, link revoked, member deleted
    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        dataset = present(await db.get(Dataset, sales.id))
        dataset.name, dataset.is_deleted = "Damaged", True
        present(await db.get(DatasetShareLink, link.id)).is_active = False
        await db.delete(await db.scalar(select(ChatSession)))
        new = Dataset(
            tenant_id=world.acme.id, workspace_id=world.workspace.id, name="Newer",
            file_type="csv", file_url="x", original_filename="x", file_size_bytes=5,
        )
        db.add(new)
        await db.commit()
    await storage.delete_file(storage.DATASETS_BUCKET, sales.file_url)
    await test_db.delete(viewer)
    await test_db.commit()

    result = await backups.run_restore(backup.id, world.users["org_admin"].id)
    assert result["files_restored"] == 1
    assert result["rows_left_out"] == {"chat_sessions": 1}  # its member is gone

    async with TestSessionLocal() as db, router.tenant_route(world.acme.id, db):
        dataset = present(await db.get(Dataset, sales.id))
        assert (dataset.name, dataset.is_deleted) == ("Sales", False)
        assert not present(await db.get(DatasetShareLink, link.id)).is_active
        assert present(await db.get(Dataset, new.id)).name == "Newer"
    content = await storage.download_file_bytes(storage.DATASETS_BUCKET, sales.file_url)
    assert content == CSV
    await test_db.refresh(world.acme)
    assert world.acme.current_storage_bytes == 15

    # The restore can be undone
    names = (await test_db.scalars(select(StorageBackup.name))).all()
    assert "Before restoring: Backup" in names


async def test_only_new_files_are_copied_and_old_backups_expire(test_db, world, sales):
    first = await backup_now(test_db, world, "First")
    second = await backup_now(test_db, world, "Second")
    assert (present(first.details)["new_bytes"], present(second.details)["new_bytes"]) == (len(CSV), 0)

    long_ago = datetime.now(timezone.utc) - timedelta(days=40)
    first.started_at = long_ago
    await test_db.commit()
    assert await backups.delete_old_backups(test_db, world.acme.id) == 1
    # The second backup still needs the file that came with the first one
    async with TestSessionLocal() as db:
        target = io.BytesIO()
        await backups.write_zip(present(await db.get(StorageBackup, second.id)), target)
    archive = zipfile.ZipFile(target)
    assert archive.read(f"files/datasets/{sales.file_url}") == CSV
    assert json.loads(archive.read("data/datasets.json"))[0]["name"] == "Sales"

    # The newest backup stays, even if it is old
    second.started_at = long_ago
    await test_db.commit()
    assert await backups.delete_old_backups(test_db, world.acme.id) == 0


async def test_a_backup_with_a_storage_problem_fails(test_db, world, sales, monkeypatch):
    async def unreachable(bucket, path):
        raise ConnectionError("storage is down")

    monkeypatch.setattr(backups, "download_file_bytes", unreachable)
    with pytest.raises(ConnectionError):
        await backups.create_backup(world.acme.id, name="Broken")
    backup = await test_db.scalar(select(StorageBackup))
    assert backup.status == "failed"
    assert "storage is down" in backup.error_message


async def test_daily_backups(test_db, world, sales):
    todo = await backup_tasks._plan_day()
    assert todo == [world.acme.id]  # Beta has no content
    await backup_tasks._daily_backup(world.acme.id)
    backup = await test_db.scalar(select(StorageBackup))
    assert (backup.status, backup.is_automated) == ("completed", True)


async def test_owner_manages_backups(client, test_db, world, sales, owner_headers, jobs):
    body = {"tenant_id": str(world.acme.id)}
    res = await client.post(BACKUPS, headers=world.headers("org_admin"), json=body)
    assert res.status_code == 403

    res = await client.post(BACKUPS, headers=owner_headers, json=body)
    assert res.status_code == 202, res.text
    backup_id = res.json()["id"]
    assert jobs == [("run_backup_task", backup_id)]
    res = await client.post(BACKUPS, headers=owner_headers, json=body)
    assert res.status_code == 409  # one at a time
    res = await client.post(f"{BACKUPS}/{backup_id}/restore", headers=owner_headers)
    assert res.status_code == 409  # not finished

    await backups.run_backup(uuid.UUID(backup_id))
    await test_db.refresh(await test_db.get(StorageBackup, uuid.UUID(backup_id)))
    listed = (await client.get(BACKUPS, headers=owner_headers)).json()["backups"][0]
    assert (listed["tenant_name"], listed["can_restore"]) == ("Acme", True)

    res = await client.get(f"{BACKUPS}/{backup_id}/download", headers=owner_headers)
    assert res.status_code == 200
    assert "data/datasets.json" in zipfile.ZipFile(io.BytesIO(res.content)).namelist()

    res = await client.post(f"{BACKUPS}/{backup_id}/restore", headers=owner_headers)
    assert res.status_code == 202
    assert jobs[-1][:2] == ("restore_backup_task", backup_id)

    res = await client.delete(f"{BACKUPS}/{backup_id}", headers=owner_headers)
    assert res.status_code == 204
    left = [
        name for _, _, files in os.walk(storage.LOCAL_UPLOADS_DIR / "backups") for name in files
    ]
    assert left == []


# ─── Found while opening every page ───────────────────────────────────────────


async def test_billing_contract_is_created_once(client, test_db, world):
    for _ in range(2):
        res = await client.get(
            f"{API}/org/billing/costs", headers=world.headers("org_admin"),
        )
        assert res.status_code == 200, res.text
    assert await test_db.scalar(select(func.count(RentalContract.id))) == 1


async def test_browsers_can_read_error_answers(monkeypatch):
    """Without CORS headers a browser hides the error behind a "network error"."""
    assert isinstance(app, FastAPI)

    async def broken():
        raise RuntimeError("boom")

    app.add_api_route("/test-broken", broken)
    try:
        transport = ASGITransport(app=app, raise_app_exceptions=False)
        async with AsyncClient(transport=transport, base_url="http://test") as browser:
            res = await browser.get(
                "/test-broken", headers={"Origin": "http://localhost:3000"},
            )
    finally:
        app.router.routes.pop()
    assert res.status_code == 500
    assert "boom" not in res.text
    assert res.headers["access-control-allow-origin"] == "http://localhost:3000"
