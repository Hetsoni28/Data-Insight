"""AI routing and AI endpoint rules: failover, job privacy, chat ownership."""

import json
import uuid
from types import SimpleNamespace
from typing import cast

import pytest

from app.core.exceptions import AIServiceException
from app.core.security import create_access_token
from app.models.chat import ChatSession
from app.models.user import User
from app.services.ai.base import BaseLLMProvider, LLMResponse
from app.services.ai.router import LLMRouter
from tests.helpers import present
from tests.integration.test_security_fixes import (  # noqa: F401
    API,
    PASSWORD_HASH,
    isolated,
    world,
)

pytestmark = pytest.mark.asyncio


class FakeProvider(BaseLLMProvider):
    """Streams the given tokens, failing before (or after) them when told to."""

    def __init__(self, name, tokens=(), fail_at=None):
        self.provider_name = name
        self.tokens = list(tokens)
        self.fail_at = fail_at  # index of the token to fail at; None = never
        self.models_seen = []

    async def generate(self, prompt, system_instruction=None, temperature=0.2,
                       max_tokens=4096, json_mode=False, model=None):
        self.models_seen.append(model)
        if self.fail_at is not None:
            raise RuntimeError(f"{self.provider_name} down")
        return LLMResponse("".join(self.tokens), 1, 1, 2, 0.0, 1.0, self.provider_name, "m")

    async def generate_stream(self, prompt, system_instruction=None, temperature=0.2,
                              max_tokens=4096, model=None):
        self.models_seen.append(model)
        for i, token in enumerate(self.tokens):
            if i == self.fail_at:
                raise RuntimeError(f"{self.provider_name} broke")
            yield token
        if self.fail_at is not None and self.fail_at >= len(self.tokens):
            raise RuntimeError(f"{self.provider_name} broke")

    def is_available(self):
        return True


def make_router(groq, gemini):
    router = LLMRouter()
    router.groq_provider = groq
    router.gemini_provider = gemini
    return router


async def collect(stream):
    return [token async for token in stream]


async def test_stream_fails_over_when_first_provider_fails_before_answering():
    router = make_router(FakeProvider("groq", ["x"], fail_at=0), FakeProvider("gemini", ["Hello", " there"]))
    assert await collect(router.generate_stream("hi", task_type="chat")) == ["Hello", " there"]


async def test_stream_does_not_repeat_an_answer_that_broke_halfway():
    gemini = FakeProvider("gemini", ["never"])
    router = make_router(FakeProvider("groq", ["Hel", "lo"], fail_at=1), gemini)
    received = []
    with pytest.raises(AIServiceException):
        async for token in router.generate_stream("hi", task_type="chat"):
            received.append(token)
    assert received == ["Hel"]
    assert gemini.models_seen == []  # no second, duplicate answer was started


async def test_stream_fails_over_on_an_empty_answer():
    router = make_router(FakeProvider("groq", []), FakeProvider("gemini", ["ok"]))
    assert await collect(router.generate_stream("hi", task_type="chat")) == ["ok"]


async def test_stream_reports_failure_when_every_provider_fails():
    router = make_router(FakeProvider("groq", fail_at=0), FakeProvider("gemini", fail_at=0))
    with pytest.raises(AIServiceException, match="All configured AI providers failed"):
        await collect(router.generate_stream("hi"))


async def test_model_name_only_goes_to_its_own_provider():
    groq = FakeProvider("groq", fail_at=0)
    gemini = FakeProvider("gemini", ["ok"])
    router = make_router(groq, gemini)
    await collect(router.generate_stream("hi", preferred_provider="groq", model="groq-model"))
    assert groq.models_seen == ["groq-model"]
    assert gemini.models_seen == [None]


async def test_configured_models_are_real_names():
    from app.core.config import settings

    assert settings.GROQ_DEFAULT_MODEL != "qwen/qwen3.6-27b"
    for retired in ("gemini-2.0-flash", "gemini-1.5-flash"):
        assert retired not in settings.GEMINI_FALLBACK_MODELS
        assert retired != settings.GEMINI_DEFAULT_MODEL


async def test_job_status_needs_login(client):
    res = await client.get(f"{API}/ai/jobs/any-id")
    assert res.status_code == 401


async def test_job_result_of_another_organization_is_hidden(client, world, monkeypatch):
    from app.worker.celery_app import celery_app

    def fake_result(job_id):
        return SimpleNamespace(status="SUCCESS", result={"answer": "secret", "tenant_id": str(world.beta.id)})

    monkeypatch.setattr(celery_app, "AsyncResult", fake_result)
    res = await client.get(f"{API}/ai/jobs/job-1", headers=world.headers("org_admin"))
    assert res.status_code == 404
    assert "secret" not in res.text


async def test_own_job_result_and_failure_are_readable(client, world, monkeypatch):
    from app.worker.celery_app import celery_app

    jobs = {
        "ok": SimpleNamespace(status="SUCCESS", result={"answer": "fine", "tenant_id": str(world.acme.id)}),
        "bad": SimpleNamespace(status="FAILURE", result=RuntimeError("boom")),
    }
    monkeypatch.setattr(celery_app, "AsyncResult", lambda job_id: jobs[job_id])

    res = await client.get(f"{API}/ai/jobs/ok", headers=world.headers("org_admin"))
    assert res.status_code == 200 and res.json()["result"]["answer"] == "fine"

    res = await client.get(f"{API}/ai/jobs/bad", headers=world.headers("org_admin"))
    assert res.status_code == 200
    assert res.json()["status"] == "FAILURE" and res.json()["error"]


async def test_analysis_of_another_organizations_dataset_is_refused(client, world):
    other = await world.dataset(world.beta)
    res = await client.post(
        f"{API}/ai/analyze", headers=world.headers("org_admin"), json={"dataset_id": str(other.id)},
    )
    assert res.status_code == 404


async def test_ai_dashboard_rejects_a_bad_dataset_id(client, world):
    res = await client.post(
        f"{API}/tenant-dashboards/ai-generate",
        headers=world.headers("org_admin"),
        json={"dataset_id": "not-an-id", "prompt": "Sales"},
    )
    assert res.status_code == 422


async def _owner_headers(test_db, world):
    owner = User(
        email="owner@platform.com", full_name="Owner", hashed_password=PASSWORD_HASH,
        role="owner", is_owner=True, is_active=True, is_email_verified=True, token_version=1,
        tenant_id=world.beta.id,
    )
    test_db.add(owner)
    await test_db.commit()
    token = create_access_token(str(owner.id), "owner", str(world.beta.id), 1)
    return {"Authorization": f"Bearer {token}"}


async def test_owner_chat_cannot_write_into_someone_elses_chat(client, world, test_db):
    headers = await _owner_headers(test_db, world)
    theirs = ChatSession(tenant_id=world.acme.id, user_id=world.users["org_admin"].id, title="private")
    test_db.add(theirs)
    await test_db.commit()

    form = {"message": "hi", "workspace_id": "owner", "history": "[]", "session_id": str(theirs.id)}
    res = await client.post(f"{API}/owner/ai/chat", headers=headers, data=form)
    assert res.status_code == 404

    res = await client.get(f"{API}/owner/ai/chat/sessions/{theirs.id}", headers=headers)
    assert res.status_code == 404


async def test_owner_chat_rejects_a_bad_session_id(client, world, test_db):
    headers = await _owner_headers(test_db, world)
    form = {"message": "hi", "workspace_id": "owner", "history": "[]", "session_id": "not-an-id"}
    res = await client.post(f"{API}/owner/ai/chat", headers=headers, data=form)
    assert res.status_code == 422

    res = await client.get(f"{API}/owner/ai/chat/sessions/{uuid.uuid4()}", headers=headers)
    assert res.status_code == 404


# ── Second round: cleaning, reports, dashboards, Excel AI ─────────────────────
import polars as pl  # noqa: E402

from app.core import storage  # noqa: E402
from app.services.ai.cleaning_agent import CleaningAgent  # noqa: E402
from tests.integration.test_security_fixes import write_upload  # noqa: E402

SALES = (
    b"region,product,revenue,status\n"
    b"North,Chairs,10, open \n"
    b"South,Desks,20,\n"
    b"North,Chairs,10, open \n"
    b"West,Lamps,30,closed\n"
)


class FixedRouter:
    """Answers every AI call with the same text."""

    def __init__(self, content):
        self.content = content

    async def generate(self, **kwargs):
        return LLMResponse(self.content, 10, 5, 15, 0.0, 1.0, "groq", "openai/gpt-oss-120b")


async def test_cleaning_suggestions_unwrap_and_keep_only_valid_operations():
    df = pl.DataFrame({"status": [" a", None], "revenue": [1, 2]})
    answer = json.dumps({"operations": [
        {"column": "status", "operation": "trim_whitespace", "reason": "spaces"},
        {"column": "status", "operation": "fill_null", "value": "open", "reason": "gaps"},
        {"column": "nope", "operation": "trim_whitespace", "reason": "no such column"},
        {"column": "status", "operation": "delete_everything", "reason": "not allowed"},
        {"column": "status", "operation": "fill_null", "reason": "no value"},
        {"column": "revenue", "operation": "drop_duplicates", "reason": "dupes"},
    ]})
    agent = CleaningAgent(cast(LLMRouter, FixedRouter(answer)))
    ops = await agent.suggest_cleaning(df, {})
    # No row is there twice, so drop_duplicates is left out too
    assert [(o["column"], o["operation"]) for o in ops] == [
        ("status", "trim_whitespace"), ("status", "fill_null"),
    ]
    assert present(agent.last_response).total_tokens == 15


async def test_cleaning_fixes_keep_column_types_and_count_every_row():
    df = pl.DataFrame({
        "qty": [1, None, 3, 3] * 50,
        "name": [" a ", None, "b", "b"] * 50,
    })
    answer = json.dumps({"operations": [
        {"column": "qty", "operation": "fill_null", "value": "Unknown"},
        {"column": "qty", "operation": "trim_whitespace"},
        {"column": "qty", "operation": "to_uppercase"},
        {"column": "qty", "operation": "fill_null", "value": "0"},
        {"column": "name", "operation": "to_uppercase", "reason": "Found 3 bad cells"},
    ]})
    agent = CleaningAgent(cast(LLMRouter, FixedRouter(answer)))
    ops = await agent.suggest_cleaning(df)
    by = {(o["column"], o["operation"]): o for o in ops}
    assert set(by) == {
        ("qty", "fill_null"), ("name", "to_uppercase"), ("*", "drop_duplicates"),
        ("name", "trim_whitespace"), ("name", "fill_null"),
    }
    assert by[("qty", "fill_null")]["value"] == 0
    # Reasons are counted from all 200 rows, not taken from the AI
    assert by[("name", "to_uppercase")]["reason"] == "150 cells are not in capital letters."
    assert by[("qty", "fill_null")]["reason"] == "50 of 200 rows are empty in this column."

    cleaned = agent.apply_operations(df, [
        {"column": "qty", "operation": "fill_null", "value": "Unknown"},
        {"column": "qty", "operation": "trim_whitespace"},
        {"column": "qty", "operation": "fill_null", "value": "0"},
    ])
    assert agent.applied == 1
    assert cleaned["qty"].dtype == pl.Int64
    assert cleaned["qty"].null_count() == 0


async def test_cleaning_still_suggests_fixes_when_the_ai_fails():
    class Broken:
        async def generate(self, **kwargs):
            raise RuntimeError("no AI")

    df = pl.DataFrame({"city": [" Pune", "Delhi", "Delhi"], "n": [1, 2, 2]})
    agent = CleaningAgent(cast(LLMRouter, Broken()))
    ops = await agent.suggest_cleaning(df)
    assert [(o["column"], o["operation"]) for o in ops] == [
        ("*", "drop_duplicates"), ("city", "trim_whitespace"),
    ]


async def test_ai_dashboard_builder_saves_the_ai_layout(world, test_db, isolated, monkeypatch):
    import app.api.v1.tenant_dashboards as td
    from app.models.dashboard import Dashboard
    from tests.conftest import TestSessionLocal

    layout = {"widgets": [{"type": "chart_bar", "title": "Revenue by region",
                           "config": {"dimension": "region", "metric": "revenue"}}]}

    class Router:
        async def generate(self, **kwargs):
            assert kwargs["json_mode"] is True
            return LLMResponse(json.dumps(layout), 10, 5, 15, 0.0, 1.0, "groq", "m")

    monkeypatch.setattr("app.services.ai.router.LLMRouter", Router)
    ds = await world.dataset(world.acme)
    dash = Dashboard(tenant_id=world.acme.id, created_by_id=world.users["org_admin"].id,
                     primary_dataset_id=ds.id, name="x", layout_json={"widgets": []})
    test_db.add(dash)
    await test_db.commit()

    await td.generate_dashboard_background_task(dash.id, ds.id, "Revenue by region", world.acme.id)

    async with TestSessionLocal() as s:
        widgets = present(present(await s.get(Dashboard, dash.id)).layout_json)["widgets"]
    assert [(w["type"], w["config"]["dimension"], w["config"]["aggregation"]) for w in widgets] == [
        ("chart_bar", "region", "SUM"),
    ]
    assert widgets[0]["config"]["dataset_id"] == str(ds.id) and widgets[0]["id"]


async def test_excel_auto_clean_points_at_the_right_rows(client, world, isolated):
    ds = await world.dataset(world.acme)
    write_upload(storage.DATASETS_BUCKET, ds.file_url, SALES)
    res = await client.post(f"{API}/excel-ai/auto-clean", headers=world.headers("org_admin"),
                            json={"dataset_id": str(ds.id)})
    assert res.status_code == 200, res.text
    body = res.json()
    status_fill = next(f for f in body["fill_instructions"] if f["column"] == "status")
    assert status_fill["null_excel_rows"] == [3]       # data row 2 sits on Excel row 3
    assert status_fill["fill_value"] == "open"         # most common value, without the spaces
    assert body["duplicate_excel_rows"] == [4]         # the repeat, not the first copy
    trims = next(t for t in body["trim_columns"] if t["column"] == "status")
    assert [c["excel_row"] for c in trims["cells"]] == [2, 4]


async def test_excel_categorize_uses_the_ai_answer(client, world, isolated, monkeypatch):
    from app.services.ai_service import AIService

    answers = iter(['["Furniture", "Lighting"]', '["Furniture", "Furniture", "Furniture", "Lighting"]'])

    async def fake_generate(self, **kwargs):
        return LLMResponse(next(answers), 10, 5, 15, 0.0, 1.0, "groq", "m")

    monkeypatch.setattr(LLMRouter, "generate", fake_generate)
    ds = await world.dataset(world.acme)
    write_upload(storage.DATASETS_BUCKET, ds.file_url, SALES)
    res = await client.post(f"{API}/excel-ai/categorize-column", headers=world.headers("org_admin"),
                            json={"dataset_id": str(ds.id), "column_name": "product", "mode": "categorize"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["defined_categories"] == ["Furniture", "Lighting", "Other"]
    assert body["labels"] == ["Furniture", "Furniture", "Furniture", "Lighting"]
