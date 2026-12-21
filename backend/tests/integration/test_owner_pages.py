"""The owner's pages show counted numbers, and their buttons do what they say."""
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.api.deps import get_shared_db
from app.main import app
from app.models.ai_token_usage import AITokenUsage
from app.models.audit_log import AuditLog
from app.models.auth import LoginHistory
from app.models.billing_activity import BillingActivity
from app.models.invoice import Invoice, InvoiceStatus
from app.models.notification import Notification
from app.models.storage import StorageBucket, StorageFile
from app.models.user import User
from app.models.webhook import Webhook
from app.models.webhook_delivery import WebhookDeliveryLog
from app.services import platform_stats
from tests.helpers import present
from tests.integration.test_feature_fixes import (  # noqa: F401  (fixtures)
    owner_headers,
    sales,
)
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    isolated,
    world,
)

pytestmark = pytest.mark.asyncio

NOW = datetime.now(timezone.utc)

OWNER_PAGES = (
    "admin/monitoring", "admin/tenants", "admin/users",
    "leads/", "leads/stats",
    "owner/ai/activity", "owner/ai/providers", "owner/ai/usage",
    "owner/analytics/attention", "owner/analytics/daily", "owner/analytics/forecast",
    "owner/analytics/growth", "owner/analytics/organizations", "owner/analytics/overview",
    "owner/api-gateway/keys", "owner/api-gateway/overview", "owner/api-gateway/requests",
    "owner/audit/events", "owner/audit/overview",
    "owner/billing/activity", "owner/billing/invoices", "owner/billing/organizations",
    "owner/billing/overview", "owner/billing/requests",
    "owner/features", "owner/health",
    "owner/integrations/deliveries", "owner/integrations/webhooks",
    "owner/security/overview", "owner/security/sessions", "owner/security/sign-ins",
    "support/dashboard", "support/staff",
)


@pytest.fixture(autouse=True)
def leads_use_the_test_database(client, test_db):
    async def shared():
        yield test_db

    app.dependency_overrides[get_shared_db] = shared


@pytest.fixture
def get(client, owner_headers):
    async def fetch(path: str, **params):
        res = await client.get(f"{API}/{path}", headers=owner_headers, params=params)
        assert res.status_code == 200, (path, res.text)
        return res.json()

    return fetch


@pytest.mark.parametrize("page", OWNER_PAGES)
async def test_only_the_owner_can_open_it(client, world, owner_headers, page):
    res = await client.get(f"{API}/{page}", headers=owner_headers)
    assert res.status_code == 200, res.text
    res = await client.get(f"{API}/{page}", headers=world.headers("org_admin"))
    assert res.status_code == 403, page


# ─── Counting ─────────────────────────────────────────────────────────────────


async def test_days_and_months_without_rows_are_zero(test_db, world):
    test_db.add_all([
        AITokenUsage(tenant_id=world.acme.id, feature="x", model="m", total_tokens=5, created_at=at)
        for at in (NOW, NOW, NOW - timedelta(days=3), NOW - timedelta(days=40))
    ])
    await test_db.commit()
    count = platform_stats.func.count(AITokenUsage.id)
    days = await platform_stats.per_day(test_db, AITokenUsage.created_at, 7, {"n": count})
    assert [d["n"] for d in days] == [0, 0, 0, 1, 0, 0, 2]
    assert days[-1]["date"] == NOW.strftime("%Y-%m-%d")
    months = await platform_stats.per_month(test_db, AITokenUsage.created_at, 4, count)
    assert len(months) == 4
    assert sum(months) == 4


async def test_no_percentage_without_earlier_data():
    assert platform_stats.percent_change(5, 0) is None
    assert platform_stats.percent_change(150, 100) == 50.0
    assert platform_stats.percent_change(0, 100) == -100.0


async def test_ai_pages_read_the_usage_that_is_recorded(get, test_db, world):
    test_db.add_all([
        AITokenUsage(
            tenant_id=world.acme.id, user_id=world.users["viewer"].id, feature="copilot_chat",
            model="groq:openai/gpt-oss-120b", total_tokens=900, cost_usd=0.5, latency_ms=400,
        ),
        AITokenUsage(
            tenant_id=world.beta.id, feature="report_generation", model="gemini:old-model",
            total_tokens=100, cost_usd=0.25, latency_ms=600,
        ),
    ])
    await test_db.commit()
    usage = await get("owner/ai/usage", days=7)
    assert usage["totals"] == {
        "requests": 2, "tokens": 1000, "cost_usd": 0.75, "avg_latency_ms": 500,
        "people": 1, "organizations": 2,
    }
    assert usage["change"]["requests"] is None
    assert len(usage["daily"]) == 7
    assert {(m["provider"], m["model"]) for m in usage["models"]} == {
        ("Groq", "openai/gpt-oss-120b"), ("Google Gemini", "old-model"),
    }
    assert {o["name"] for o in usage["organizations"]} == {"Acme", "Beta"}
    assert (await get("owner/ai/activity"))["total"] == 2
    groq, gemini = (await get("owner/ai/providers"))["providers"]
    assert groq["requests"] == 1
    assert gemini["models"][-1] == {
        "name": "old-model", "role": "earlier", "input_price": None, "output_price": None,
        "requests": 1, "tokens": 100, "cost_usd": 0.25, "avg_latency_ms": 600,
    }


async def test_recurring_revenue_is_not_the_same_as_collected_money(get, test_db, world):
    world.acme.mrr = 15_000.0
    world.beta.mrr = 9_000.0
    world.beta.is_active = False
    test_db.add_all([
        Invoice(tenant_id=world.acme.id, amount=amount, status=status, invoice_date=at)
        for amount, status, at in (
            (250.0, InvoiceStatus.paid, NOW),
            (100.0, InvoiceStatus.paid, NOW - timedelta(days=45)),
            (70.0, InvoiceStatus.failed, NOW),
        )
    ])
    test_db.add(AITokenUsage(
        tenant_id=world.acme.id, feature="x", model="m", total_tokens=1, cost_usd=25.0,
    ))
    await test_db.commit()

    billing = await get("owner/billing/overview")
    assert (billing["mrr"], billing["arr"], billing["paying"]) == (15_000, 180_000, 1)
    assert (billing["collected_30d"], billing["collected_total"]) == (250, 350)
    assert billing["collected_change"] == 150.0
    assert billing["failed"] == {"count": 1, "amount": 70}
    assert (billing["ai_cost_30d"], billing["ai_cost_share"]) == (25, 10.0)

    revenue = (await get("owner/analytics/overview"))["revenue"]
    assert (revenue["mrr"], revenue["collected_30d"]) == (15_000, 250)
    growth = (await get("owner/analytics/growth", months=12))["data"]
    assert len(growth) == 12
    assert sum(m["collected"] for m in growth) == 350
    assert growth[-1]["organizations"] == 2

    invoices = await get("owner/billing/invoices", status="failed")
    assert invoices["total"] == 1
    assert invoices["data"][0]["organization"] == "Acme"
    suspended = await get("owner/billing/organizations", status="suspended")
    assert [o["name"] for o in suspended["data"]] == ["Beta"]


async def test_forecast_needs_earlier_months(get, test_db, world):
    assert (await get("owner/analytics/forecast"))["data"] == []
    starts = platform_stats.last_months(4)
    test_db.add_all([
        Invoice(
            tenant_id=world.acme.id, amount=amount, status=InvoiceStatus.paid,
            invoice_date=start + timedelta(days=1),
        )
        for start, amount in zip(starts, (100.0, 110.0, 121.0), strict=False)
    ])
    await test_db.commit()
    forecast = await get("owner/analytics/forecast")
    assert forecast["monthly_growth_percent"] == 10.0
    assert len(forecast["data"]) == 11  # six months, the running one included, plus five
    assert forecast["data"][-1]["forecast"] == pytest.approx(121 * 1.1**6, abs=0.1)


async def test_growth_ends_with_what_exists_now(get, sales):
    days = (await get("owner/storage/analytics"))["data"]
    assert len(days) == 30
    overview = await get("owner/storage/overview")
    assert days[-1]["total_bytes"] == overview["datasets"]["bytes"] == 10
    assert overview["datasets"]["count"] == 1


# ─── Needs attention ──────────────────────────────────────────────────────────


async def test_a_new_lead_is_shown_to_the_owner(get, client, test_db, monkeypatch):
    from app.api.v1 import leads

    async def no_email(**_kwargs):
        return None

    monkeypatch.setattr(leads.email_service, "send_lead_inquiry_confirmation", no_email)
    monkeypatch.setattr(leads.email_service, "send_new_lead_notification", no_email)
    res = await client.post(f"{API}/leads/inquire", json={
        "company_name": "Nord AG", "contact_person": "Ida", "business_email": "ida@nord-ag.com",
    })
    assert res.status_code == 200, res.text
    assert "New lead: Nord AG" in [n["title"] for n in await get("notifications")]
    items = (await get("owner/analytics/attention"))["data"]
    assert "1 new lead is waiting for a first contact" in [i["title"] for i in items]
    assert (await get("leads/stats"))["pipeline"]["new"] == 1


async def test_attention_lists_real_problems(get, client, test_db, world):
    hook = Webhook(tenant_id=world.acme.id, name="ERP", url="https://x.test", secret="s", events=[])
    test_db.add(hook)
    await test_db.flush()
    test_db.add_all([
        WebhookDeliveryLog(webhook_id=hook.id, tenant_id=world.acme.id, success=False),
        Invoice(
            tenant_id=world.acme.id, amount=70.0, status=InvoiceStatus.failed, invoice_date=NOW,
        ),
    ])
    world.beta.max_storage_gb = 10
    world.beta.current_storage_bytes = 9 * 1024**3
    world.users["viewer"].locked_until = NOW + timedelta(minutes=10)
    await test_db.commit()
    res = await client.post(
        f"{API}/org/billing/cancel", headers=world.headers("org_admin"),
        json={"reason": "Too expensive"},
    )
    assert res.status_code == 200, res.text

    items = (await get("owner/analytics/attention"))["data"]
    titles = [i["title"] for i in items]
    for expected in (
        "Acme: payment failed", "Acme asked to cancel", "Acme: webhook “ERP” is failing",
        "Beta used 90% of its storage", "1 account is locked after wrong passwords",
    ):
        assert expected in titles
    order = [i["severity"] for i in items]
    assert order == sorted(order, key=["critical", "warning", "info"].index)
    # The owner is told, too
    assert "Acme asked to cancel" in [n["title"] for n in await get("notifications")]


# ─── Security and audit log ───────────────────────────────────────────────────


async def test_sign_ins_and_unknown_values(get, test_db, world):
    viewer = world.users["viewer"]
    test_db.add_all([
        LoginHistory(user_id=viewer.id, success=False, failure_reason="Invalid password",
                     browser="Unknown Browser", os="Windows", ip_address="10.0.0.1"),
        LoginHistory(user_id=viewer.id, success=True, ip_address="10.0.0.1"),
    ])
    await test_db.commit()
    overview = await get("owner/security/overview")
    assert overview["failed_sign_ins_30d"] == 1
    assert sum(d["succeeded"] for d in overview["daily_sign_ins"]) == 1
    assert "admin" in overview["admins_without_two_step"][-1]["role"]
    failed = await get("owner/security/sign-ins", failed_only=True)
    assert failed["total"] == 1
    assert failed["data"][0]["browser"] is None


async def test_audit_log_can_be_searched_and_filtered(get, test_db, world):
    admin = world.users["org_admin"]
    test_db.add_all([
        AuditLog(action="dataset.upload", tenant_id=world.acme.id, user_id=admin.id),
        AuditLog(action="dataset.delete", tenant_id=world.beta.id, status="failure"),
        AuditLog(action="account.deactivated", actor_user_id=admin.id, status="Success"),
    ])
    await test_db.commit()
    overview = await get("owner/audit/overview")
    assert overview["areas"][0] == {"area": "dataset", "events": 2}
    assert (overview["total"], overview["failed_30d"], overview["people_30d"]) == (3, 1, 1)

    events = await get("owner/audit/events", area="dataset", limit=1)
    assert events["total"] == 2
    assert len(events["data"]) == 1
    assert (await get("owner/audit/events", search="acme"))["total"] >= 1
    assert (await get("owner/audit/events", status="success"))["total"] == 2
    uploaded = (await get("owner/audit/events", search="dataset.upload"))["data"][0]
    assert uploaded["user_email"] == admin.email
    assert uploaded["organization"] == "Acme"


# ─── Buttons ──────────────────────────────────────────────────────────────────


async def test_changes_to_an_organization_are_logged(get, client, test_db, world, owner_headers):
    url = f"{API}/admin/tenants/{world.acme.id}"
    res = await client.patch(url, headers=owner_headers, json={"name": "Acme Group", "plan": "custom"})
    assert res.status_code == 200, res.text
    res = await client.patch(url, headers=owner_headers, json={"plan": "gold"})
    assert res.status_code == 422
    activity = (await get(f"admin/tenants/{world.acme.id}/activity"))["data"]
    assert activity[0]["action"] == "organization.updated"
    assert activity[0]["user"] == "owner@platform.com"
    found = await get("admin/users", search="acme group", limit=2)
    assert found["total"] == 4
    assert len(found["data"]) == 2


async def test_the_owner_cannot_be_deactivated(client, test_db, owner_headers):
    owner = present(await test_db.scalar(select(User).where(User.is_owner == True)))
    res = await client.patch(
        f"{API}/admin/users/{owner.id}/status", headers=owner_headers, json={"is_active": False},
    )
    assert res.status_code == 403


async def test_owner_answers_a_capacity_request(get, client, test_db, world, owner_headers):
    res = await client.post(
        f"{API}/org/billing/resource-requests", headers=world.headers("org_admin"),
        json={"resource_type": "storage", "requested_capacity": "500 GB", "business_reason": "Growth"},
    )
    assert res.status_code == 200, res.text
    request = (await get("owner/billing/requests"))["data"][0]
    assert (request["organization"], request["status"]) == ("Acme", "submitted")
    res = await client.patch(
        f"{API}/owner/billing/requests/{request['id']}", headers=owner_headers,
        json={"status": "approved", "note": "Done tomorrow"},
    )
    assert res.status_code == 200, res.text
    answer = await test_db.scalar(
        select(Notification).where(Notification.user_id == world.users["org_admin"].id),
    )
    assert present(answer).message == "Done tomorrow"


async def test_support_tickets_have_names_and_can_be_assigned(get, client, test_db, world, owner_headers):
    url = f"{API}/support/tickets"
    body = {"subject": "Slow import", "description": "It takes an hour", "priority": "high"}
    res = await client.post(url, headers=owner_headers, json=body)
    assert res.status_code == 422  # the owner has to choose an organization
    res = await client.post(url, headers=owner_headers, json={**body, "tenant_id": str(world.beta.id)})
    assert res.status_code == 200, res.text
    ticket = res.json()
    assert ticket["organization"] == "Beta"
    assert ticket["created_at"].endswith("+00:00")

    staff = (await get("support/staff"))["data"]
    url = f"{url}/{ticket['id']}"
    res = await client.patch(url, headers=owner_headers, json={"assigned_to_id": staff[0]["id"]})
    assert res.json()["assignee"] == "owner@platform.com"
    res = await client.patch(
        url, headers=owner_headers, json={"assigned_to_id": str(world.users["viewer"].id)},
    )
    assert res.status_code == 422
    res = await client.patch(url, headers=owner_headers, json={"status": "closed"})
    assert res.json()["resolved_at"]
    dashboard = await get("support/dashboard")
    assert dashboard["closed"] == 1
    assert dashboard["resolution_minutes"] is not None
    assert (await get("support/tickets", open_only=True))["total"] == 0


async def test_incident_can_be_resolved(client, owner_headers):
    res = await client.post(
        f"{API}/support/incidents", headers=owner_headers,
        json={"title": "Imports are slow", "description": "Since 9:00", "severity": "major"},
    )
    assert res.status_code == 200, res.text
    res = await client.patch(
        f"{API}/support/incidents/{res.json()['id']}", headers=owner_headers,
        json={"status": "resolved"},
    )
    assert res.json()["resolved_at"]


async def test_announcement_reaches_every_member_once(get, client, test_db, world, owner_headers):
    res = await client.post(
        f"{API}/support/broadcast", headers=owner_headers,
        json={"title": "Maintenance", "message": "Tonight at 22:00", "tenant_id": str(world.acme.id)},
    )
    assert res.json() == {"people": 4, "organizations": 1}
    notes = await client.get(f"{API}/notifications", headers=world.headers("viewer"))
    assert [n["title"] for n in notes.json()] == ["Maintenance"]
    assert await get("notifications") == []  # other people's messages are not the owner's


async def test_bucket_with_files_is_not_deleted(client, test_db, owner_headers):
    bucket = StorageBucket(name="keep-me")
    test_db.add(bucket)
    await test_db.flush()
    test_db.add(StorageFile(
        bucket_id=bucket.id, file_name="a.csv", file_path="a.csv", file_type="text/csv",
    ))
    await test_db.commit()
    res = await client.delete(f"{API}/owner/storage/buckets/{bucket.id}", headers=owner_headers)
    assert res.status_code == 409


async def test_flag_changes_are_logged(client, test_db, owner_headers):
    url = f"{API}/owner/features"
    res = await client.post(url, headers=owner_headers, json={"key": "New Editor", "name": "x"})
    assert res.status_code == 422
    res = await client.post(url, headers=owner_headers, json={"key": "new_editor", "name": "Editor"})
    assert res.status_code == 201, res.text
    res = await client.patch(f"{url}/new_editor/toggle", headers=owner_headers, json={"is_enabled": True})
    assert res.json()["is_enabled"] is True
    log = await test_db.scalar(select(AuditLog).where(AuditLog.action == "feature.toggle"))
    assert present(log).extra_metadata == {"is_enabled": True}


async def test_status_change_names_who_did_it(client, test_db, world, owner_headers):
    res = await client.post(f"{API}/owner/billing/{world.acme.id}/toggle-status", headers=owner_headers)
    assert res.json()["is_active"] is False
    activity = await test_db.scalar(select(BillingActivity))
    assert present(activity).actor_id is not None
