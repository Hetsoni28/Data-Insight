"""Features that claimed success, or showed invented numbers, without doing the work."""
import io
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy import select

from app.api.deps import get_shared_db
from app.core import storage
from app.core.exceptions import AIServiceException
from app.main import app
from app.models.ai_token_usage import AITokenUsage
from app.models.billing_activity import BillingActivity
from app.models.dashboard import Dashboard
from app.models.invoice import Invoice, InvoiceStatus
from app.models.report import Report, ReportStatus
from app.models.report_schedule import ReportSchedule
from app.models.workspace import Workspace
from app.services import domain_verification, email, entitlements
from app.services.ai.base import LLMResponse
from app.services.ai.router import LLMRouter
from app.services.ingestion.polars_engine import PolarsEngine
from app.services.ingestion.profiler import DataProfiler
from app.services.tenant_analytics import TenantAnalyticsService
from app.worker.tasks import ai_report_tasks, schedule_tasks
from tests.integration.test_feature_fixes import (  # noqa: F401  (fixtures)
    BLUEPRINT,
    in_workspace,
    new_report,
    owner_headers,
    sales,
)
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    TestSessionLocal,
    isolated,
    world,
    write_upload,
)

pytestmark = pytest.mark.asyncio


def ai_response(content="", tokens=120):
    return LLMResponse(
        content=content, prompt_tokens=tokens - 20, completion_tokens=20,
        total_tokens=tokens, cost_usd=0.01, latency_ms=5, provider="gemini", model="m",
    )


@pytest.fixture
def sent_emails(monkeypatch):
    """Collect the emails instead of sending them."""
    sent = []

    def fake_send(to, subject, html, attachments=None):
        sent.append(SimpleNamespace(
            to=to, subject=subject, html=html, files=[a[0] for a in attachments or []],
        ))

    monkeypatch.setattr(email, "_sync_send", fake_send)
    monkeypatch.setattr(email.settings, "SMTP_USER", "user")
    monkeypatch.setattr(email.settings, "SMTP_PASSWORD", "secret")
    return sent


# ─── Scheduled reports ────────────────────────────────────────────────────────


@pytest.fixture
def dispatched(monkeypatch):
    jobs = []
    for name in ("generate_executive_summary_task", "generate_excel_report_task"):
        monkeypatch.setattr(
            getattr(schedule_tasks, name), "delay", lambda *a, n=name: jobs.append((n, *a)),
        )
    return jobs


@pytest.fixture
def new_schedule(test_db, world):
    async def create(dataset, **kwargs):
        schedule = ReportSchedule(**{
            "tenant_id": dataset.tenant_id,
            "created_by_id": world.users["analyst"].id,
            "dataset_id": dataset.id,
            "name": "Weekly <b>sales</b>",
            "report_category": "executive",
            "export_format": "excel",
            "email_recipients": "boss@acme.com, cfo@acme.com",
            "cron_expression": "0 9 * * 1",
            "next_run_at": datetime.now(timezone.utc) - timedelta(minutes=5),
            **kwargs,
        })
        test_db.add(schedule)
        await test_db.commit()
        return schedule

    return create


async def test_one_bad_schedule_does_not_stop_the_others(
    test_db, world, sales, new_schedule, dispatched,
):
    deleted = await world.dataset(world.acme, is_deleted=True)
    broken = await new_schedule(deleted)
    unknown = await new_schedule(sales, report_category="nonsense")
    good = await new_schedule(sales)

    await schedule_tasks._process_schedules_async()
    await schedule_tasks._process_schedules_async()  # nothing is due any more

    assert [job[0] for job in dispatched] == ["generate_executive_summary_task"]
    for schedule in (broken, unknown, good):
        await test_db.refresh(schedule)
    assert not broken.is_active
    assert good.is_active and good.last_run_at

    reports = {
        r.generation_config["schedule_id"]: r
        for r in (await test_db.scalars(select(Report))).all()
    }
    assert reports[str(good.id)].status == "generating"
    assert reports[str(good.id)].ai_tokens_used == 0
    # It must not stay on "generating" forever
    assert reports[str(unknown.id)].status == "error"
    assert str(broken.id) not in reports


async def test_suspended_organization_gets_no_scheduled_reports(
    test_db, world, sales, new_schedule, dispatched,
):
    await new_schedule(sales)
    world.acme.is_suspended = True
    await test_db.commit()
    await schedule_tasks._process_schedules_async()
    assert dispatched == []


async def test_scheduled_report_is_emailed_when_it_is_ready(
    test_db, world, sales, new_schedule, dispatched, sent_emails, monkeypatch,
):
    await new_schedule(sales)
    await schedule_tasks._process_schedules_async()
    assert sent_emails == []  # nothing to send before the report exists

    from app.services.insight import texts

    async def ask(prompt):
        return ai_response('{"summary": "Sales by region.", "findings": [], "todo": []}')

    monkeypatch.setattr(ai_report_tasks, "AsyncSessionLocal", TestSessionLocal)
    monkeypatch.setattr(texts, "_ask_ai", ask)
    _, tenant_id, report_id, dataset_id = dispatched[0]
    await ai_report_tasks._process_ai_report(
        tenant_id, report_id, dataset_id, "executive",
    )

    report = await test_db.get(Report, uuid.UUID(report_id), populate_existing=True)
    assert report.status == "ready", report.error_message
    assert [e.to for e in sent_emails] == ["boss@acme.com", "cfo@acme.com"]
    assert sent_emails[0].files[0].endswith(".xlsx")
    assert "<b>sales</b>" not in sent_emails[0].html

    # The tokens the AI reported, not a fixed guess
    assert report.ai_tokens_used == 120
    usage = (await test_db.scalars(select(AITokenUsage))).one()
    assert (usage.total_tokens, usage.feature) == (120, "report_generation")
    await test_db.refresh(world.acme)
    assert world.acme.current_ai_tokens_used == 120


async def test_report_email_reports_when_it_cannot_send(monkeypatch):
    for name in ("SMTP_USER", "SMTP_PASSWORD", "RESEND_API_KEY"):
        monkeypatch.setattr(email.settings, name, "")
    assert await email.send_report_email("a@b.com", "s", "<p>x</p>", []) is False


async def test_email_message_contains_the_file(monkeypatch):
    messages = []

    class FakeSMTP:
        def __init__(self, *args, **kwargs): ...
        def starttls(self): ...
        def login(self, *args): ...
        def quit(self): ...
        def sendmail(self, sender, to, message):
            messages.append(message)

    monkeypatch.setattr(email.smtplib, "SMTP", FakeSMTP)
    email._sync_send("a@b.com", "s", "<p>x</p>", [("r.pdf", b"%PDF", "application/pdf")])
    email._sync_send("a@b.com", "s", "<p>x</p>")
    assert 'filename="r.pdf"' in messages[0] and "application/pdf" in messages[0]
    assert "multipart/alternative" in messages[1] and "attachment" not in messages[1]


# ─── Dataset actions ──────────────────────────────────────────────────────────


async def test_analyze_really_reads_the_file(client, test_db, in_workspace, sales):
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/analyze", headers=in_workspace("analyst"),
    )
    assert res.status_code == 200, res.text
    await test_db.refresh(sales)
    assert sales.status == "ready", sales.error_message
    assert sales.row_count == 3
    assert "revenue" in sales.profile["columns"]
    assert (await test_db.scalars(select(AITokenUsage))).all() == []  # no AI was used


async def test_analyze_reports_a_broken_file(client, test_db, world, in_workspace):
    missing = await world.dataset(world.acme)
    await client.post(
        f"{API}/tenant-datasets/{missing.id}/analyze", headers=in_workspace("analyst"),
    )
    await test_db.refresh(missing)
    assert missing.status == "error"


async def test_create_dashboard_creates_one(client, test_db, in_workspace, sales):
    sales.profile = {"columns": {"region": {"dtype": "str"}, "revenue": {"dtype": "int"}}}
    await test_db.commit()
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/dashboard", headers=in_workspace("analyst"),
    )
    assert res.status_code == 200, res.text
    dashboard = await test_db.get(
        Dashboard, uuid.UUID(res.json()["dashboard_id"]), populate_existing=True,
    )
    # Without an AI key the widgets come from the columns of the dataset
    assert {w["config"]["metric"] for w in dashboard.layout_json["widgets"]} == {"revenue"}


async def test_insights_are_never_invented(client, in_workspace, sales, monkeypatch):
    from app.services.ai_service import AIService

    async def answer(self, **kwargs):
        return {"answer": "Sales data of two regions."}

    monkeypatch.setattr(AIService, "copilot_chat", answer)
    res = await client.get(
        f"{API}/tenant-datasets/{sales.id}/insights", headers=in_workspace("analyst"),
    )
    assert res.json()["data"] == {
        "executive_summary": "Sales data of two regions.",
        "kpis": [], "anomalies": [], "opportunities": [],
    }


async def test_report_notes_are_never_invented(client, in_workspace, new_report, monkeypatch):
    from app.services.ai_service import AIService

    async def answer(self, **kwargs):
        return {"answer": "Not the JSON that was asked for."}

    monkeypatch.setattr(AIService, "copilot_chat", answer)
    report = await new_report()
    res = await client.get(
        f"{API}/tenant-reports/{report.id}/insights", headers=in_workspace("analyst"),
    )
    assert res.status_code == 502
    assert "Stable performance" not in res.text


async def test_report_success_rate_waits_for_a_finished_report(client, in_workspace, new_report):
    await new_report(status=ReportStatus.generating, progress=10)
    res = await client.get(f"{API}/tenant-reports/stats", headers=in_workspace("analyst"))
    assert res.status_code == 200, res.text
    assert res.json()["data"]["success_rate"] is None


async def test_report_activity_names_the_person_and_report(
    client, test_db, world, in_workspace, new_report,
):
    from app.models.audit_log import AuditLog

    report = await new_report(title="March numbers")
    test_db.add(AuditLog(
        tenant_id=world.acme.id, user_id=world.users["manager"].id, action="report.export",
        resource_type="report", resource_id=str(report.id),
    ))
    await test_db.commit()
    res = await client.get(f"{API}/tenant-reports/activities", headers=in_workspace("viewer"))
    assert res.status_code == 200, res.text
    step = next(s for s in res.json()["data"]["audit_logs"] if s["action"] == "report.export")
    assert step["report"] == "March numbers"
    assert step["user"] == (world.users["manager"].full_name or world.users["manager"].email)


async def test_ai_words_keep_only_real_numbers(test_db, world, sales, monkeypatch):
    import polars as pl

    from app.services.insight import texts
    from app.services.insight.facts import find_facts

    answer = (
        '```json\n{"summary": "North leads with 30. Sales will reach 9,999 next year.", '
        '"findings": ["North has 30 in total."], "todo": ["Grow North."], "columns": {"region": "Sales area"}}\n```'
    )

    async def ask(prompt):
        return ai_response(answer)

    monkeypatch.setattr(texts, "_ask_ai", ask)
    df = pl.DataFrame({"region": ["North", "South", "North"], "amount": [10.0, 5.0, 20.0]})
    facts = find_facts(df, "Sales")
    words = await texts.write_texts(
        facts, "the whole dataset", test_db, world.acme.id, str(world.users["analyst"].id), sales.id,
    )
    # The invented 9,999 is left out; the real total of North (30) stays
    assert words["executive_summary"] == "North leads with 30."
    assert words["column_descriptions"] == {"region": "Sales area"}
    assert words["by_ai"] and words["tokens"] == 120
    usage = (await test_db.scalars(select(AITokenUsage))).one()
    assert (usage.total_tokens, usage.feature) == (120, "excel_generation")


# ─── Organization settings ────────────────────────────────────────────────────


async def test_domain_needs_the_dns_record(client, test_db, world, monkeypatch):
    records = {}
    monkeypatch.setattr(
        domain_verification, "_lookup_txt", lambda name: records.get(name, []),
    )
    world.beta.custom_domain = "data.acme.com"  # claimed without any proof
    world.beta.custom_domain_status = "verified"
    await test_db.commit()

    async def verify(domain):
        return await client.post(
            f"{API}/tenant-settings/advanced/verify-domain",
            headers=world.headers("org_admin"), json={"domain": domain},
        )

    body = (await verify("https://Data.Acme.com/")).json()
    assert body["status"] == "failed"
    await test_db.refresh(world.acme)
    assert world.acme.custom_domain is None

    record = body["record"]
    records[record["name"]] = ["v=spf1 -all", "datainsight-verify=wrong"]
    assert (await verify("data.acme.com")).json()["status"] == "failed"

    records[record["name"]].append(record["value"])
    assert (await verify("data.acme.com")).json()["status"] == "verified"
    await test_db.refresh(world.acme)
    await test_db.refresh(world.beta)
    assert world.acme.custom_domain == "data.acme.com"
    assert world.beta.custom_domain is None

    assert (await verify("not a domain")).status_code == 400
    # Another organization gets a different code for the same domain
    other = domain_verification.verification_record(world.beta.id, "data.acme.com")
    assert other["value"] != record["value"]


async def test_unverified_domain_shows_no_branding(
    client, test_db, world, monkeypatch,
):
    # This public route opens its own session instead of using get_db
    monkeypatch.setitem(app.dependency_overrides, get_shared_db, lambda: test_db)
    world.acme.custom_domain = "data.acme.com"
    world.acme.custom_domain_status = "failed"
    await test_db.commit()
    url = f"{API}/public/tenant-branding?domain=data.acme.com"
    assert (await client.get(url)).status_code == 404
    world.acme.custom_domain_status = "verified"
    await test_db.commit()
    assert (await client.get(url)).json()["name"] == "Acme"


async def test_logo_is_shown_after_upload(client, world):
    res = await client.post(
        f"{API}/tenant-settings/branding/logo", headers=world.headers("org_admin"),
        files={"file": ("x.html", io.BytesIO(b"<svg/>"), "image/svg+xml")},
    )
    assert res.status_code == 200, res.text
    logo = await client.get(res.json()["logo_url"])  # no sign-in needed
    assert logo.content == b"<svg/>"
    assert logo.headers["content-type"].startswith("image/svg+xml")
    assert "sandbox" in logo.headers["content-security-policy"]

    other = await client.get(f"{API}/public/logo/{world.acme.id}/secret.csv")
    assert other.status_code == 404


async def test_missing_integrations_are_not_reported_as_connected(client, test_db, world):
    async def post(path, body):
        return await client.post(
            f"{API}/tenant-settings/{path}", headers=world.headers("org_admin"), json=body,
        )

    res = await post("integrations/connect", {"provider": "slack", "api_key": "xoxb-1"})
    assert res.status_code == 501
    res = await post("data-connections/test", {"provider": "snowflake", "host": "h", "username": "u"})
    assert res.status_code == 400
    res = await post("notifications/test", {"type": "slack"})
    assert res.status_code == 501
    res = await post("notifications/test", {"type": "email"})
    assert res.status_code == 503  # no email account in the tests


async def test_notification_test_tells_the_truth(client, world, sent_emails, monkeypatch):
    async def send():
        return await client.post(
            f"{API}/tenant-settings/notifications/test",
            headers=world.headers("org_admin"), json={"type": "email"},
        )

    assert (await send()).status_code == 200
    assert sent_emails[0].to == "org_admin@acme.com"

    def refuse(*args, **kwargs):
        raise OSError("refused")

    monkeypatch.setattr(email, "_sync_send", refuse)
    assert (await send()).status_code == 502


async def test_postgres_connection_test(client, world, monkeypatch):
    import asyncpg

    async def connect(**kwargs):
        if kwargs["password"] != "p@ss/word":
            raise OSError("password authentication failed")

        async def close(): ...
        return SimpleNamespace(close=close)

    monkeypatch.setattr(asyncpg, "connect", connect)
    for password, status in (("p@ss/word", 200), ("no", 400)):
        res = await client.post(
            f"{API}/tenant-settings/data-connections/test",
            headers=world.headers("org_admin"),
            json={"provider": "postgres", "host": "db", "database": "d",
                  "username": "u", "password": password},
        )
        assert res.status_code == status, res.text


# ─── Platform owner numbers ───────────────────────────────────────────────────


async def test_monitoring_is_measured(client, owner_headers, monkeypatch):
    from app.core import request_metrics

    request_metrics._requests.clear()
    request_metrics.record_request(100, 200)
    request_metrics.record_request(300, 503)
    data = (await client.get(f"{API}/admin/monitoring", headers=owner_headers)).json()
    assert data["error_rate"] == 50.0
    assert data["api_latency_ms"] == 200.0
    assert "server-error-rate" in [a["id"] for a in data["alerts"]]
    assert data["uptime_seconds"] >= 0


async def test_owner_counts_two_step_users(client, test_db, world, sales, owner_headers):
    world.users["viewer"].mfa_enabled = True
    await test_db.commit()
    tenants = (await client.get(f"{API}/admin/tenants", headers=owner_headers)).json()
    acme = next(t for t in tenants["data"] if t["slug"] == "acme")
    assert (acme["two_step_users"], acme["users_count"]) == (1, 4)
    assert acme["datasets_count"] == 1
    assert acme["industry"] is None


async def test_owner_storage_counts_datasets(client, test_db, world, sales, owner_headers):
    world.acme.current_storage_bytes = 4 * 1024**3
    await test_db.commit()
    res = await client.get(f"{API}/owner/storage/organizations", headers=owner_headers)
    acme = next(o for o in res.json()["organizations"] if o["name"] == "Acme")
    assert acme["file_count"] == 1
    assert acme["percent_used"] == 80.0


# ─── Analytics page ───────────────────────────────────────────────────────────


@pytest.fixture
def analyzed(test_db):
    """Give a dataset a file and the profile that belongs to it."""
    async def analyze(dataset, csv: str):
        write_upload(storage.DATASETS_BUCKET, dataset.file_url, csv.encode())
        df = PolarsEngine.read_csv_from_bytes(csv.encode())
        dataset.profile = DataProfiler.profile_dataframe(df)
        dataset.row_count, dataset.column_count = len(df), len(df.columns)
        await test_db.commit()
        return dataset
    return analyze


def monthly_sales(months):
    """15 months of sales: 100, 110, 120 ..."""
    rows = [
        f"{i},{2024 + i // 12}-{i % 12 + 1:02d}-05,{'North' if i % 2 else 'South'},{100 + i * 10}"
        for i in range(months)
    ]
    return "\n".join(["customer_id,order_date,region,revenue", *rows]) + "\n"


async def analytics(client, headers, name, **params):
    res = await client.get(f"{API}/tenant-analytics/{name}", headers=headers, params=params)
    assert res.status_code == 200, res.text
    return res.json()


async def test_analytics_compares_real_months(client, in_workspace, sales, analyzed):
    await analyzed(sales, monthly_sales(15))
    headers, dataset_id = in_workspace("manager"), str(sales.id)

    kpis = (await analytics(client, headers, "kpis", dataset_id=dataset_id))["kpis"]
    # ID numbers are not added up
    assert [k["title"] for k in kpis] == ["Total Revenue"]
    assert kpis[0]["value"] == "$2,550.0"
    assert kpis[0]["percentage_change"] == round(10 / 230 * 100, 1)
    assert kpis[0]["sparkline"][-1] == 240

    # The 12 latest months, not the 12 oldest
    trend = (await analytics(client, headers, "trends", dataset_id=dataset_id))["trends"][0]
    assert [trend["data"][0]["date"], trend["data"][-1]["date"]] == ["2024-04-01", "2025-03-01"]

    groups = (await analytics(client, headers, "performance", dataset_id=dataset_id))["performances"]
    assert [g["dimension"] for g in groups] == ["Region"]
    assert sum(i["contribution"] for i in groups[0]["items"]) == pytest.approx(100, abs=0.2)
    assert {i["growth"] for i in groups[0]["items"]} == {None}


async def test_analytics_shows_no_change_without_dates(client, in_workspace, sales, analyzed):
    await analyzed(sales, "region,revenue\nNorth,10\nSouth,20\n")
    for params in ({"dataset_id": str(sales.id)}, {}):
        for kpi in (await analytics(client, in_workspace("viewer"), "kpis", **params))["kpis"]:
            assert kpi["percentage_change"] is None
            assert kpi["sparkline"] == []


async def test_analytics_finds_gaps_and_outliers(client, in_workspace, sales, analyzed):
    rows = [f"{i % 7 + 1}.5,x{i}" for i in range(40)]
    await analyzed(sales, "\n".join(["amount,code", *rows, "-500,", "-500,"]) + "\n")

    report = (await analytics(client, in_workspace("viewer"), "data-quality"))["quality_reports"][0]
    assert report["missing_values"] == 2
    assert report["duplicate_records"] == 2
    assert report["completeness"] < 100

    anomaly, = (await analytics(client, in_workspace("viewer"), "anomalies"))["anomalies"]
    assert anomaly["actual_value"] == -500
    assert anomaly["date"] is None


async def test_analytics_stays_in_the_selected_workspace(
    client, test_db, world, in_workspace, sales, analyzed,
):
    await analyzed(sales, "region,revenue\nNorth,10\nSouth,20\n")
    other = Workspace(tenant_id=world.acme.id, name="Other", slug="other")
    test_db.add(other)
    await test_db.commit()
    headers = {**in_workspace("viewer"), "x-workspace-id": str(other.id)}

    assert (await analytics(client, in_workspace("viewer"), "kpis"))["kpis"]
    assert (await analytics(client, headers, "kpis"))["kpis"] == []


async def test_forecast_needs_a_history(test_db, world):
    service = TenantAnalyticsService(test_db)

    async def forecast(*uploads):
        datasets = [
            SimpleNamespace(created_at=datetime(2026, month, 1), row_count=rows)
            for month, rows in uploads
        ]

        async def resolve(actor):
            return datasets

        setattr(service, "_resolve_datasets", resolve)
        return (await service.get_forecast(cast(Any, None)))["forecasts"]

    assert await forecast((1, 100)) == []

    # Two points always fit a line, so no accuracy is claimed
    two, = await forecast((1, 100), (2, 100))
    assert two["model_accuracy"] is None
    assert two["confidence_interval"] == []
    assert two["predicted_data"][0] == {"date": "2026-03", "value": 300}

    # Months without uploads count as months: 100 records each month
    steady, = await forecast((1, 100), (3, 200), (4, 100))
    assert steady["slope_per_month"] == 100
    assert steady["model_accuracy"] == 100.0


async def test_analytics_ai_is_counted_and_fails_honestly(
    client, test_db, world, in_workspace, sales, monkeypatch,
):
    async def answer(self, prompt, **kwargs):
        return ai_response("Revenue is 35.", tokens=70)

    monkeypatch.setattr(LLMRouter, "generate", answer)
    url, body = f"{API}/tenant-analytics/ai/chat", {"message": "How much revenue?"}
    res = await client.post(url, headers=in_workspace("viewer"), json=body)
    assert res.json() == {"response": "Revenue is 35."}
    usage = await test_db.scalar(
        select(AITokenUsage).where(AITokenUsage.feature == "analytics_chat"),
    )
    assert usage.total_tokens == 70

    async def fail(self, prompt, **kwargs):
        raise AIServiceException()

    monkeypatch.setattr(LLMRouter, "generate", fail)
    res = await client.post(url, headers=in_workspace("viewer"), json=body)
    assert res.status_code >= 500


# ─── Billing page ─────────────────────────────────────────────────────────────


async def test_billing_shows_only_what_is_known(client, test_db, world):
    headers = world.headers("org_admin")
    world.acme.max_storage_gb = 5
    world.acme.current_storage_bytes = 1024**3
    await test_db.commit()

    resources = (await client.get(f"{API}/org/billing/resources", headers=headers)).json()
    assert set(resources) == {"storage", "ai_processing"}
    assert resources["storage"]["allocated_gb"] == 5
    assert resources["storage"]["used_gb"] == 1


async def test_unlimited_plans_have_no_overage(client, test_db, world):
    world.acme.max_storage_gb = entitlements.UNLIMITED_STORAGE_GB
    world.acme.max_ai_tokens_per_month = entitlements.UNLIMITED_AI_TOKENS
    world.acme.current_ai_tokens_used = entitlements.UNLIMITED_AI_TOKENS * 2
    await test_db.commit()

    res = await client.get(f"{API}/org/billing/costs", headers=world.headers("org_admin"))
    costs = res.json()
    assert costs["ai_token_allocation"] is None
    assert costs["ai_overage_fee"] == 0
    assert costs["total_due"] == costs["base_rental_fee"]


# ─── What the billing page promises ───────────────────────────────────────────

UNSUPPORTED = (
    "soc", "hipaa", "99.9", "sla", "24/7", "vpc", "single-tenant", "snowflake",
    "bigquery", "white-label", "on-premise", "zero data", "aes",
)


@pytest.mark.parametrize("path", ["plans", "contract", "costs"])
async def test_billing_only_promises_what_exists(client, world, path):
    res = await client.get(f"{API}/org/billing/{path}", headers=world.headers("org_admin"))
    assert res.status_code == 200
    words = res.text.lower()
    assert [claim for claim in UNSUPPORTED if claim in words] == []


async def test_asking_about_a_plan_is_not_a_cancellation(client, test_db, world):
    res = await client.post(
        f"{API}/org/billing/plan-inquiry", json={"message": "We have three companies."},
        headers=world.headers("org_admin"),
    )
    assert res.json() == {"status": "received"}
    saved = (await test_db.scalars(select(BillingActivity))).all()
    assert [a.event_type for a in saved] == ["plan_inquiry"]
    assert "three companies" in saved[0].description
    res = await client.post(
        f"{API}/org/billing/plan-inquiry", json={"message": ""}, headers=world.headers("viewer"),
    )
    assert res.status_code == 403
