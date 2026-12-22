"""The words around the facts: written by AI when it can, by code when it cannot.

AI sees only the facts (facts.py). Every sentence it writes is checked: a sentence
with a number that is not in the facts is left out, so no invented figure reaches a file.
"""

from __future__ import annotations

import json
import re
import uuid
from typing import Any

from loguru import logger

from app.services.insight.facts import allowed_numbers, fmt

NUMBER = re.compile(r"-?\d[\d,]*\.?\d*")


def _is_known(number: float, known: list[float]) -> bool:
    return any(abs(number - k) <= max(abs(k) * 0.005, 0.051) for k in known)


def checked(sentences: list[str], known: list[float]) -> list[str]:
    """Only sentences whose every number comes from the facts."""
    keep = []
    for sentence in sentences:
        numbers = [float(n.replace(",", "")) for n in NUMBER.findall(sentence) if n.replace(",", "").strip("-.")]
        if all(_is_known(n, known) for n in numbers):
            keep.append(sentence.strip())
    return keep


def from_code(facts: dict[str, Any]) -> dict[str, Any]:
    """The texts without AI: the findings as code wrote them."""
    findings = facts["findings"]
    return {
        "executive_summary": " ".join(findings[:3]),
        "insights": findings,
        "recommendations": facts["todo"],
        "anomaly_summary": " ".join(t for t in findings if "usual" in t),
        "column_descriptions": {},
        "by_ai": False,
        "tokens": 0,
    }


def _prompt(facts: dict[str, Any], focus: str) -> str:
    measures = "\n".join(
        f"- {m['column']}: total {fmt(m['total'])}, average {fmt(m['average'])}, lowest {fmt(m['min'])}, "
        f"highest {fmt(m['max'])}, empty cells {m['empty']}" for m in facts["measures"]
    )
    columns = ", ".join(f"{c} ({k})" for c, k in facts["column_kinds"].items())
    findings = "\n".join(f"- {t}" for t in facts["findings"])
    return f"""You write the text of a business report about the dataset "{facts['name']}" for managers.
The report is about: {focus}.

All facts were calculated from all {fmt(facts['rows'])} rows:
{findings}

Measures:
{measures or '- none'}

Columns: {columns}

Return ONLY this JSON:
{{
  "summary": "2 or 3 short sentences: what the data shows and what matters most",
  "findings": ["each finding above, rewritten in plain words, most important first"],
  "todo": ["3 to 5 concrete things to do, each based on a finding above"],
  "columns": {{"<column>": "what the column holds, in a few plain words"}}
}}

Rules: use ONLY numbers that appear above, written the same way. Never estimate, round
differently or add a number. No words like "leverage" or "robust". Short sentences."""


async def _ask_ai(prompt: str):
    """The AI answer, or None when no AI is set up on this server."""
    from app.core.config import settings
    from app.services.ai.router import LLMRouter

    if not (settings.GROQ_API_KEY or settings.GEMINI_API_KEY):
        return None
    router = LLMRouter(groq_api_key=settings.GROQ_API_KEY, gemini_api_key=settings.GEMINI_API_KEY)
    return await router.generate(prompt=prompt, task_type="deep_report", temperature=0.2,
                                 max_tokens=6000, json_mode=True)


async def write_texts(facts: dict[str, Any], focus: str = "the whole dataset", session=None,
                      tenant_id=None, user_id=None, dataset_id=None, report_id=None,
                      feature: str = "excel_generation") -> dict[str, Any]:
    """AI texts checked against the facts; the code texts when AI is not available."""
    base = from_code(facts)
    try:
        response = await _ask_ai(_prompt(facts, focus))
        if response is None:
            return base
        if session is not None and tenant_id is not None:
            from app.services.ai_usage import record_ai_usage

            await record_ai_usage(
                session, response, tenant_id=tenant_id, feature=feature, dataset_id=dataset_id, report_id=report_id,
                user_id=uuid.UUID(str(user_id)) if user_id else None,
            )
        base["tokens"] = int(getattr(response, "total_tokens", 0) or 0)
        match = re.search(r"\{.*\}", response.content or "", re.DOTALL)
        data = json.loads(match.group()) if match else {}
    except Exception as exc:  # AI is a nice-to-have: the facts are complete without it
        logger.warning(f"[insight] AI texts not written: {exc}")
        return base

    known = allowed_numbers(facts)
    summary = checked(re.split(r"(?<=[.!?])\s+", str(data.get("summary") or "")), known)
    findings = checked([str(t) for t in data.get("findings") or [] if t], known)
    todo = checked([str(t) for t in data.get("todo") or [] if t], known)
    raw_columns = data.get("columns")
    columns: dict[Any, Any] = raw_columns if isinstance(raw_columns, dict) else {}
    return {
        # A part AI could not write without a wrong number falls back to the code text
        "executive_summary": " ".join(summary) or base["executive_summary"],
        "insights": findings if len(findings) >= max(1, len(facts["findings"]) // 2) else base["insights"],
        "recommendations": todo[:5] or base["recommendations"],
        "anomaly_summary": base["anomaly_summary"],
        "column_descriptions": {str(k): str(v) for k, v in columns.items() if k in facts["column_kinds"] and not NUMBER.search(str(v))},
        "by_ai": bool(summary or findings or todo),
        "tokens": base["tokens"],
    }
