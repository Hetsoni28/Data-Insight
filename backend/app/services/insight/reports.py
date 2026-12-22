"""Making a report of any kind: facts from the whole file, checked words, one workbook.

Every report kind (executive, ai-insight, forecast, dashboard, excel) goes through
make_report. The kinds differ only in what the AI is asked to focus on and in which
workbook sheets they show.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

import polars as pl
from loguru import logger

from app.services.insight.facts import find_facts, fmt
from app.services.insight.texts import from_code, write_texts
from app.services.insight.workbook import build_workbook

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
FOCUS = {
    "executive": "the overall picture, for managers who need the main points",
    "ai-insight": "patterns, unusual values and the quality of the data",
    "forecast": "how the main number changes over time and where it is heading",
    "dashboard": "the main groups and the trend over time",
    "excel": "the whole dataset",
}
KINDS = {"trend_forecast": "forecast"}


async def read_dataset(dataset) -> pl.DataFrame:
    """The dataset file as it was uploaded."""
    from app.core.storage import DATASETS_BUCKET, download_file_bytes
    from app.services.ingestion.polars_engine import PolarsEngine

    file_bytes = await download_file_bytes(DATASETS_BUCKET, dataset.file_url)
    ext = Path(dataset.file_url or "").suffix.lower().lstrip(".")
    if not ext and dataset.original_filename:
        ext = Path(dataset.original_filename).suffix.lower().lstrip(".")
    ext = ext or str(dataset.file_type or "csv").lower().lstrip(".")
    try:
        return PolarsEngine.load_from_bytes(file_bytes=file_bytes, file_type=ext)
    except Exception as exc:
        logger.warning(f"[report] could not read the file as {ext} ({exc}), trying CSV")
        return PolarsEngine.read_csv_from_bytes(file_bytes)


def _json_safe(value: Any) -> Any:
    return json.loads(json.dumps(value, default=str))


def to_blueprint(facts: dict[str, Any], texts: dict[str, Any], kind: str) -> dict[str, Any]:
    """What is stored with the report: the facts, the words and the shapes the pages
    and the CSV, JSON and PDF exports read."""
    main = facts["main"]
    key = "total" if main else "rows"
    what = main or "rows"
    measure = next((m for m in facts["measures"] if m["column"] == main), None)
    kpis = [{"label": "Rows", "value": fmt(facts["rows"], 0), "trend": ""},
            {"label": "Columns", "value": fmt(facts["columns"], 0), "trend": ""}]
    if measure:
        kpis.append({"label": f"Total {main}", "value": fmt(measure["total"]), "trend": ""})
    change = facts.get("change")
    if change and change.get("percent") is not None:
        kpis.append({"label": f"{what}, {change['now_label']}", "value": fmt(change["now"]),
                     "trend": f"{change['percent']:+}% from {change['before_label']}"})
    kpis.append({"label": "Empty cells", "value": fmt(facts["empty_cells"], 0), "trend": ""})

    charts = [{
        "chartId": f"by-{b['column']}", "title": f"{what} by {b['column']}", "chartType": "bar",
        "xAxisKey": "name", "yAxisKey": "value",
        "data": [{"name": i["value"], "value": i.get("total", i["rows"])} for i in b["items"]],
    } for b in facts["breakdowns"]]
    full = [m for m in facts["months"] if not m["partial"]]
    if full:
        charts.insert(0, {"chartId": "months", "title": f"{what} each month", "chartType": "line",
                          "xAxisKey": "name", "yAxisKey": "value",
                          "data": [{"name": m["label"], "value": m[key]} for m in full]})

    forecast = facts.get("forecast") or {}
    trendline = [{"period": m["label"], "historicalValue": m[key], "predictedValue": None,
                  "pessimisticBound": None, "optimisticBound": None} for m in full]
    if trendline and forecast.get("months"):
        trendline[-1]["predictedValue"] = trendline[-1]["historicalValue"]  # joins the two lines
    trendline += [{"period": m["label"], "historicalValue": None, "predictedValue": m["value"],
                   "pessimisticBound": m["low"], "optimisticBound": m["high"]} for m in forecast.get("months") or []]

    risks = [t for t in facts["findings"] if any(w in t for w in ("usual", "empty", "twice", " down "))]
    span = f", from {facts['first_date']} to {facts['last_date']}" if facts["first_date"] else ""
    summary = texts.get("executive_summary") or ""
    stored_facts = {**facts, "unusual": [{k: v for k, v in u.items() if k != "examples"} for u in facts["unusual"]]}
    return _json_safe({
        "kind": kind,
        "datasetSummary": f"{fmt(facts['rows'], 0)} rows and {fmt(facts['columns'], 0)} columns of {facts['name']}{span}.",
        "companyOverview": summary,
        "executiveKPIs": kpis,
        "topInsights": texts.get("insights") or facts["findings"],
        "keyRecommendations": texts.get("recommendations") or facts["todo"],
        "potentialRisks": risks,
        "charts": charts,
        "predictedTrendline": trendline,
        "forecastTitle": f"{what.capitalize()} for the next months" if forecast.get("months") else "No forecast",
        "executiveSummary": forecast.get("method") or forecast.get("reason") or summary,
        "growthDrivers": [],
        "riskFactors": [],
        "dashboardTitle": facts["name"],
        "dashboardSummary": summary,
        "facts": stored_facts,
        "texts": {k: v for k, v in texts.items() if k != "tokens"},
    })


def notes(blueprint: dict[str, Any]) -> dict[str, Any] | None:
    """The report's notes as they were written when it was made, or None for older reports."""
    texts, facts = blueprint.get("texts"), blueprint.get("facts")
    if not isinstance(texts, dict) or not isinstance(facts, dict):
        return None
    findings = texts.get("insights") or []
    return {
        "executive_summary": texts.get("executive_summary") or "",
        "key_findings": findings,
        "trends": [t for t in facts.get("findings", []) if " from " in t and ("up " in t or "down " in t)],
        "anomalies": [t for t in facts.get("findings", []) if "usual" in t],
        "risks": blueprint.get("potentialRisks") or [],
        "opportunities": [],
        "recommendations": texts.get("recommendations") or [],
    }


async def _dataset_of(session, report):
    from app.models.dataset import Dataset

    dataset = await session.get(Dataset, report.dataset_id) if report.dataset_id else None
    if dataset is None or dataset.tenant_id != report.tenant_id or getattr(dataset, "is_deleted", False):
        raise LookupError("The dataset of this report no longer exists.")
    return dataset


async def rebuild_workbook(session, report) -> bytes:
    """A workbook for a report whose saved file is gone, made again from its dataset."""
    dataset = await _dataset_of(session, report)
    df = await read_dataset(dataset)
    facts = await asyncio.to_thread(find_facts, df, dataset.name, dataset.data_quality_score)
    saved = (report.ai_blueprint or {}).get("texts")
    texts = saved if isinstance(saved, dict) else from_code(facts)
    kind = (report.ai_blueprint or {}).get("kind") or (report.generation_config or {}).get("category") or "excel"
    return await asyncio.to_thread(build_workbook, df, facts, texts, KINDS.get(kind, kind), report.title)


async def make_report(session, report, kind: str) -> None:
    """Makes the report's facts, words and workbook, saves the file and marks it ready.
    A failure is saved on the report in plain words."""
    from app.core.storage import REPORTS_BUCKET, report_storage_path, upload_file
    from app.models.report import ReportStatus

    kind = KINDS.get(kind, kind)
    try:
        report.status, report.progress, report.error_message = ReportStatus.generating, 5, None
        await session.commit()
        dataset = await _dataset_of(session, report)
        df = await read_dataset(dataset)
        report.progress = 25
        await session.commit()

        facts = await asyncio.to_thread(find_facts, df, dataset.name, dataset.data_quality_score)
        report.progress = 45
        await session.commit()

        allow_ai = True
        try:
            from app.services.quota_service import QuotaService

            await QuotaService(session).check_ai_quota(report.tenant_id)
        except Exception as exc:  # out of AI tokens: the report is still made, with code-written text
            logger.info(f"[report] {report.id} without AI: {exc}")
            allow_ai = False
        objective = str((report.generation_config or {}).get("objective") or "").strip()[:300]
        focus = FOCUS.get(kind, FOCUS["excel"]) + (f". The reader asked for: {objective}" if objective else "")
        texts = (await write_texts(facts, focus, session, report.tenant_id, report.created_by_id, dataset.id,
                                   report.id, "report_generation") if allow_ai else from_code(facts))
        report.progress = 75
        await session.commit()

        workbook = await asyncio.to_thread(build_workbook, df, facts, texts, kind, report.title)
        safe = "".join(c if c.isalnum() or c in "_-" else "_" for c in (report.title or "report"))[:60]
        path = await upload_file(REPORTS_BUCKET, workbook,
                                 report_storage_path(report.tenant_id, report.id, f"{safe}.xlsx"), content_type=XLSX)

        report.ai_blueprint = to_blueprint(facts, texts, kind)
        report.ai_tokens_used = texts.get("tokens") or 0
        report.output_url = path
        report.output_size_bytes = len(workbook)
        report.generation_config = {**(report.generation_config or {}), "output_file_url": path}
        report.status, report.progress = ReportStatus.ready, 100
        await session.commit()
        logger.info(f"[report] {report.id} ready: {kind}, {facts['rows']} rows, {len(workbook)} bytes")
    except Exception as exc:
        logger.exception(f"[report] {report.id} failed: {exc}")
        await session.rollback()
        report.status = ReportStatus.error
        report.error_message = (str(exc) if isinstance(exc, LookupError)
                                else "The report could not be made from this file. Please try again.")[:500]
        await session.commit()
        return

    from app.services.report_delivery import deliver_scheduled_report

    await deliver_scheduled_report(session, report)


async def run_report(report_id: str, kind: str, session_factory=None) -> None:
    """Entry point for the background jobs."""
    from app.models.report import Report

    if session_factory is None:
        from app.db.session import AsyncSessionLocal as session_factory
    async with session_factory() as session:
        report = await session.get(Report, uuid.UUID(str(report_id)))
        if report is None or report.is_deleted:
            logger.error(f"[report] {report_id} not found")
            return
        await make_report(session, report, kind)
