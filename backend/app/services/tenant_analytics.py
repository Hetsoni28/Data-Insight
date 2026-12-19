import math
import re
import uuid
from datetime import datetime
from typing import Any

from loguru import logger
from scipy import stats
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant_context import tenant_id_or_403
from app.core.config import settings
from app.core.exceptions import ForbiddenException, ValidationException
from app.models.dataset import Dataset, DatasetStatus
from app.models.user import User
from app.services.ai.router import LLMRouter
from app.services.ai_usage import record_ai_usage
from app.services.audit_service import AuditService
from app.services.dataset import DatasetService
from app.services.quota_service import QuotaService

CURRENCY_WORDS = ("revenue", "price", "cost", "monthly", "total", "charge")


def _rows_to_dicts(result: dict) -> list[dict]:
    """Convert DuckDB engine {columns: [...], rows: [[...]]} to [{col: val, ...}]."""
    columns = result.get("columns", [])
    rows = result.get("rows", [])
    return [dict(zip(columns, row)) for row in rows]


def _quoted(column: str) -> str:
    """A column name as a SQL identifier."""
    return '"' + column.replace('"', '""') + '"'


def _label(column: str) -> str:
    return column.replace("_", " ").title()


def _holds_dates(info: dict) -> bool:
    """CSV files have no date type, so dates arrive as text such as 2024-01-31."""
    if info.get("type") in ("datetime", "date"):
        return True
    top_values = info.get("top_values")
    if info.get("type") != "categorical" or not isinstance(top_values, list):
        return False
    values = [v.get("value") for v in top_values if isinstance(v, dict)]
    try:
        return bool(values) and all(
            re.match(r"\d{4}-\d{2}-\d{2}", str(v)) and datetime.fromisoformat(str(v))
            for v in values
        )
    except ValueError:
        return False


class TenantAnalyticsService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID | None = None):
        self.session = session
        self.workspace_id = workspace_id
        self.dataset_service = DatasetService(session)

    async def _resolve_datasets(self, actor: User) -> list[Dataset]:
        """Fetch the ready datasets of the tenant, limited to the active workspace if any."""
        if not actor.tenant_id:
            raise ForbiddenException("Organization required.")

        stmt = select(Dataset).where(
            and_(
                Dataset.tenant_id == actor.tenant_id,
                Dataset.is_deleted == False,
                Dataset.status == DatasetStatus.ready,
                *(
                    [Dataset.workspace_id == self.workspace_id]
                    if self.workspace_id
                    else []
                ),
            ),
        ).order_by(Dataset.created_at.desc())
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    def _get_columns_dict(self, profile: dict) -> dict:
        """Normalize profile columns to always return a {col_name: info} dict."""
        cols = profile.get("columns", {})
        if isinstance(cols, dict):
            return cols
        if isinstance(cols, list):
            result = {}
            for item in cols:
                if isinstance(item, dict):
                    name = item.get("name") or item.get("col") or str(item)
                    result[name] = item
            return result
        return {}

    async def _get_auto_columns(self, dataset_id: uuid.UUID, actor: User):
        ds = await self.dataset_service.get_dataset(dataset_id, actor)
        if ds.status != DatasetStatus.ready or not ds.profile:
            raise ValidationException(
                "Dataset is not ready for analytics or has no profile.",
            )

        return (ds, *self._sort_columns(ds.profile))

    def _sort_columns(self, profile: dict) -> tuple[list[str], list[str], list[str]]:
        """Split the columns into (numeric, categorical, date)."""
        numeric_cols, categorical_cols, date_cols = [], [], []
        for col, info in self._get_columns_dict(profile).items():
            if _holds_dates(info):
                date_cols.append(col)
            elif info.get("type") == "categorical":
                categorical_cols.append(col)
            # Adding up ID numbers means nothing
            elif info.get("type") == "numeric" and not re.search(
                r"(^|[_\s])id$", col.lower(),
            ):
                numeric_cols.append(col)
        return numeric_cols, categorical_cols, date_cols

    @staticmethod
    def _quality_text(ds: Dataset) -> str:
        score = ds.data_quality_score
        return "not measured" if score is None else f"{score}%"

    @staticmethod
    def _average_quality(datasets: list[Dataset]) -> float | None:
        scores = [
            d.data_quality_score for d in datasets if d.data_quality_score is not None
        ]
        return sum(scores) / len(scores) if scores else None

    async def _monthly_totals(
        self, actor: User, dataset_id: uuid.UUID, date_col: str, columns: list[str],
    ) -> list[dict]:
        """Sum the columns per month, for the 12 most recent months, oldest first."""
        sums = ", ".join(
            f"SUM(TRY_CAST({_quoted(c)} AS DOUBLE)) AS v{i}" for i, c in enumerate(columns)
        )
        result = await self.dataset_service.execute_query(
            dataset_id,
            f"""
            SELECT DATE_TRUNC('month', TRY_CAST({_quoted(date_col)} AS TIMESTAMP)) AS month, {sums}
            FROM dataset
            WHERE TRY_CAST({_quoted(date_col)} AS TIMESTAMP) IS NOT NULL
            GROUP BY 1
            ORDER BY 1 DESC
            LIMIT 12
            """,
            actor,
        )
        return _rows_to_dicts(result)[::-1]

    def _detect_business_domain(self, datasets: list[Dataset]) -> str:
        domain_keywords = {
            "Sales": ["revenue", "sales", "order", "price", "discount", "customer"],
            "Finance": ["expense", "profit", "margin", "cash", "budget", "tax"],
            "HR": ["employee", "salary", "hire", "attrition", "department", "absence"],
            "Inventory": ["stock", "warehouse", "sku", "quantity", "inventory"],
        }
        scores = dict.fromkeys(domain_keywords.keys(), 0)
        for d in datasets:
            if d.profile and "columns" in d.profile:
                for col_name in self._get_columns_dict(d.profile):
                    col_lower = col_name.lower()
                    for domain, keywords in domain_keywords.items():
                        if any(kw in col_lower for kw in keywords):
                            scores[domain] += 1
        best_domain = max(scores.items(), key=lambda x: x[1])
        if best_domain[1] > 0:
            return best_domain[0]
        return "General Business"

    # --- KPIs ---
    async def get_kpis(
        self, actor: User, dataset_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        if dataset_id:
            return await self._get_dataset_kpis(actor, dataset_id)
        return await self._get_aggregate_kpis(actor)

    async def _get_dataset_kpis(
        self, actor: User, dataset_id: uuid.UUID,
    ) -> dict[str, Any]:
        _ds, numeric_cols, _categorical_cols, date_cols = await self._get_auto_columns(
            dataset_id, actor,
        )
        if not numeric_cols:
            return {"kpis": []}

        columns = numeric_cols[:4]
        sums = ", ".join(
            f"SUM(TRY_CAST({_quoted(c)} AS DOUBLE)) AS v{i}" for i, c in enumerate(columns)
        )
        result = await self.dataset_service.execute_query(
            dataset_id, f"SELECT {sums} FROM dataset", actor,
        )
        rows = _rows_to_dicts(result)
        totals = rows[0] if rows else {}
        # A change can only be shown when the data itself says which period is which
        months = (
            await self._monthly_totals(actor, dataset_id, date_cols[0], columns)
            if date_cols
            else []
        )

        kpis = []
        for i, col in enumerate(columns):
            history = [float(m.get(f"v{i}") or 0) for m in months]
            change = previous = None
            if len(history) >= 2 and history[-2] > 0:
                previous = history[-2]
                change = round((history[-1] - previous) / previous * 100, 1)
            prefix = "$" if any(w in col.lower() for w in CURRENCY_WORDS) else ""
            kpis.append(
                {
                    "id": f"kpi_{i}",
                    "title": f"Total {_label(col)}",
                    "value": f"{prefix}{round(totals.get(f'v{i}') or 0, 2):,}",
                    "previous_value": (
                        None if previous is None else f"{prefix}{round(previous, 2):,}"
                    ),
                    "percentage_change": change,
                    "trend_direction": (
                        "neutral" if not change else "up" if change > 0 else "down"
                    ),
                    "sparkline": history if len(history) >= 2 else [],
                },
            )
        return {"kpis": kpis}

    async def _get_aggregate_kpis(self, actor: User) -> dict[str, Any]:
        datasets = await self._resolve_datasets(actor)
        if not datasets:
            return {"domain": "General Business", "kpis": []}
        domain = self._detect_business_domain(datasets)
        await AuditService.log(
            self.session,
            "tenant.analytics.kpis",
            tenant_id=actor.tenant_id,
            user_id=actor.id,
        )

        quality = self._average_quality(datasets)
        values = [
            ("Datasets", f"{len(datasets):,}"),
            ("Total Records", f"{sum(d.row_count or 0 for d in datasets):,}"),
            ("Total Attributes", f"{sum(d.column_count or 0 for d in datasets):,}"),
            ("Avg Quality Score", "N/A" if quality is None else f"{quality:.1f}%"),
        ]
        # No history of these totals is stored, so no change is shown
        return {
            "domain": domain,
            "kpis": [
                {"id": f"kpi_{i}", "title": title, "value": value, "trend_direction": "neutral"}
                for i, (title, value) in enumerate(values)
            ],
        }

    # --- Trends ---
    async def get_trends(
        self, actor: User, dataset_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        if dataset_id:
            return await self._get_dataset_trends(actor, dataset_id)
        return await self._get_aggregate_trends(actor)

    async def _get_dataset_trends(
        self, actor: User, dataset_id: uuid.UUID,
    ) -> dict[str, Any]:
        _ds, numeric_cols, _categorical_cols, date_cols = await self._get_auto_columns(
            dataset_id, actor,
        )
        trends = []
        if date_cols and numeric_cols:
            num_col = numeric_cols[0]
            months = await self._monthly_totals(actor, dataset_id, date_cols[0], [num_col])
            trends.append(
                {
                    "id": "trend_1",
                    "title": f"{_label(num_col)} over time",
                    "metric": _label(num_col),
                    "data": [
                        {"date": str(m["month"])[:10], "value": round(m["v0"] or 0, 2)}
                        for m in months
                    ],
                },
            )
        elif numeric_cols:
            num_col = numeric_cols[0]
            result = await self.dataset_service.execute_query(
                dataset_id,
                f"SELECT TRY_CAST({_quoted(num_col)} AS DOUBLE) AS val FROM dataset "
                f"WHERE {_quoted(num_col)} IS NOT NULL LIMIT 50",
                actor,
            )
            trends.append(
                {
                    "id": "trend_1",
                    "title": f"{_label(num_col)}: first 50 rows",
                    "metric": _label(num_col),
                    "data": [
                        {"date": str(i), "value": round(r.get("val") or 0, 2)}
                        for i, r in enumerate(_rows_to_dicts(result), start=1)
                    ],
                },
            )
        return {"trends": trends}

    async def _get_aggregate_trends(self, actor: User) -> dict[str, Any]:
        datasets = await self._resolve_datasets(actor)
        trends = []
        if datasets:
            sorted_ds = sorted(datasets, key=lambda x: x.created_at)
            data = []
            cumulative_rows = 0
            for ds in sorted_ds:
                cumulative_rows += ds.row_count or 0
                date_str = ds.created_at.strftime("%Y-%m-%d")
                data.append({"date": date_str, "cumulative_records": cumulative_rows})
            grouped_data = {}
            for item in data:
                grouped_data[item["date"]] = item["cumulative_records"]
            final_data = [{"date": k, "value": v} for k, v in grouped_data.items()]
            if final_data:
                trends.append(
                    {
                        "id": str(uuid.uuid4()),
                        "title": "Data Volume Growth",
                        "metric": "Total Records",
                        "data": final_data,
                    },
                )
        return {"trends": trends}

    # --- Performance ---
    async def get_performance(
        self, actor: User, dataset_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        if dataset_id:
            return await self._get_dataset_performance(actor, dataset_id)
        return await self._get_aggregate_performance(actor)

    async def _segment(
        self, actor: User, ds: Dataset, cat_col: str, num_col: str | None, limit: int,
    ) -> list[dict[str, Any]]:
        """The biggest groups of a column, with their share of the whole dataset."""
        cat = _quoted(cat_col)
        measure = f"SUM(TRY_CAST({_quoted(num_col)} AS DOUBLE))" if num_col else "COUNT(*)"
        result = await self.dataset_service.execute_query(
            ds.id,
            f"""
            SELECT {cat} AS name, {measure} AS total, SUM({measure}) OVER () AS grand_total
            FROM dataset
            WHERE {cat} IS NOT NULL
              AND LOWER(CAST({cat} AS VARCHAR)) NOT IN ('none', 'null', 'nan', '')
            GROUP BY 1
            ORDER BY 2 DESC
            LIMIT {limit}
            """,
            actor,
        )
        items = []
        for row in _rows_to_dicts(result):
            total, grand_total = row.get("total") or 0, row.get("grand_total") or 0
            items.append(
                {
                    "id": str(uuid.uuid4()),
                    "name": str(row["name"]),
                    "value": round(float(total), 2),
                    "contribution": (
                        round(total / grand_total * 100, 1) if grand_total > 0 else 0.0
                    ),
                    "growth": None,
                    "trend": "neutral",
                },
            )
        return items

    async def _get_dataset_performance(
        self, actor: User, dataset_id: uuid.UUID,
    ) -> dict[str, Any]:
        ds, numeric_cols, categorical_cols, _date_cols = await self._get_auto_columns(
            dataset_id, actor,
        )
        if not numeric_cols:
            return {"performances": []}
        return {
            "performances": [
                {
                    "dimension": _label(cat_col),
                    "items": await self._segment(actor, ds, cat_col, numeric_cols[0], 10),
                }
                for cat_col in categorical_cols[:2]
            ],
        }

    async def _get_aggregate_performance(self, actor: User) -> dict[str, Any]:
        performances = []
        for ds in (await self._resolve_datasets(actor))[:3]:
            numeric_cols, categorical_cols, _date_cols = self._sort_columns(ds.profile or {})
            for cat_col in categorical_cols[:2]:
                try:
                    items = await self._segment(
                        actor, ds, cat_col, numeric_cols[0] if numeric_cols else None, 8,
                    )
                except Exception as exc:
                    # One unreadable file must not hide the other datasets
                    logger.warning(f"[Analytics] {ds.id}/{cat_col}: {exc}")
                    continue
                if items:
                    performances.append(
                        {"dimension": f"{ds.name} - {_label(cat_col)}", "items": items},
                    )
        return {"performances": performances[:4]}

    # --- Anomalies ---
    async def get_anomalies(
        self, actor: User, dataset_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        if dataset_id:
            ds, *_cols = await self._get_auto_columns(dataset_id, actor)
            anomalies = self._find_anomalies(ds)
        else:
            anomalies = [
                {**anomaly, "metric": f"{ds.name}: {anomaly['metric']}"}
                for ds in await self._resolve_datasets(actor)
                for anomaly in self._find_anomalies(ds)
            ]
        anomalies.sort(key=lambda a: a["magnitude"], reverse=True)
        return {"anomalies": anomalies[:5]}

    def _find_anomalies(self, ds: Dataset) -> list[dict[str, Any]]:
        """Highest and lowest values more than 3 standard deviations from the average."""
        profile = ds.profile or {}
        columns = self._get_columns_dict(profile)
        anomalies = []
        for col in self._sort_columns(profile)[0]:
            info = columns[col]
            mean, std = info.get("mean"), info.get("std")
            if mean is None or not std:
                continue
            for key, side, word in (("max", "above", "Highest"), ("min", "below", "Lowest")):
                if info.get(key) is None:
                    continue
                distance = abs(info[key] - mean) / std
                if distance <= 3 or math.isnan(distance):
                    continue
                anomalies.append(
                    {
                        "id": str(uuid.uuid4()),
                        "metric": _label(col),
                        "date": None,
                        "expected_value": round(mean, 2),
                        "actual_value": round(info[key], 2),
                        "magnitude": round(distance, 1),
                        "severity": "high" if distance > 5 else "medium",
                        "possible_explanation": (
                            f"{word} value is {distance:.1f} standard deviations "
                            f"{side} the average."
                        ),
                    },
                )
        return anomalies

    # --- Data Quality ---
    async def get_data_quality(
        self, actor: User, dataset_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        datasets = (
            [await self.dataset_service.get_dataset(dataset_id, actor)]
            if dataset_id
            else await self._resolve_datasets(actor)
        )
        return {
            "quality_reports": [
                {
                    "dataset_id": str(ds.id),
                    "dataset_name": ds.name,
                    "completeness": round(100 - (ds.profile.get("sparsity_pct") or 0), 1),
                    "missing_values": sum(
                        info.get("null_count") or 0
                        for info in self._get_columns_dict(ds.profile).values()
                    ),
                    "duplicate_records": ds.profile.get("duplicate_rows") or 0,
                    "quality_score": ds.profile.get("quality_score") or 0,
                }
                for ds in datasets
                if ds.profile
            ],
        }

    # --- Other Aggregate Functions (Comparisons, Forecast, AI Insights) ---
    async def get_comparisons(self, actor: User) -> dict[str, Any]:
        datasets = await self._resolve_datasets(actor)
        if not datasets:
            return {"comparisons": []}
        comparisons = []
        if len(datasets) >= 2:
            d1, d2 = datasets[0], datasets[1]
            val_a = float(d1.row_count or 0)
            val_b = float(d2.row_count or 0)
            diff = val_a - val_b
            pct_diff = (diff / val_b * 100) if val_b > 0 else 0
            comparisons.append(
                {
                    "id": str(uuid.uuid4()),
                    "title": "Row Count Comparison",
                    "entity_a": d1.name,
                    "entity_b": d2.name,
                    "value_a": val_a,
                    "value_b": val_b,
                    "absolute_difference": abs(diff),
                    "percentage_difference": round(pct_diff, 1),
                    "trend": "up" if diff > 0 else "down" if diff < 0 else "neutral",
                },
            )
        return {"comparisons": comparisons}

    async def get_forecast(self, actor: User) -> dict[str, Any]:
        """Straight-line projection of the stored records, from the upload months."""
        monthly: dict[tuple[int, int], float] = {}
        total = 0.0
        for ds in sorted(await self._resolve_datasets(actor), key=lambda d: d.created_at):
            total += float(ds.row_count or 0)
            monthly[(ds.created_at.year, ds.created_at.month)] = total

        # One month has no direction, so there is nothing to project
        n = len(monthly)
        if n < 2:
            return {"forecasts": []}

        # Count real months, so that a month without uploads is not skipped
        numbers = [year * 12 + month - 1 for year, month in monthly]
        xs = [number - numbers[0] for number in numbers]
        ys = list(monthly.values())
        mean_x, mean_y = sum(xs) / n, sum(ys) / n
        spread = sum((x - mean_x) ** 2 for x in xs)
        slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / spread
        intercept = mean_y - slope * mean_x
        missed = sum((y - (slope * x + intercept)) ** 2 for x, y in zip(xs, ys))
        variation = sum((y - mean_y) ** 2 for y in ys)

        def label(number: int) -> str:
            return f"{number // 12}-{number % 12 + 1:02d}"

        predicted, interval = [], []
        for number in range(numbers[-1] + 1, numbers[-1] + 7):
            x = number - numbers[0]
            value = max(0.0, slope * x + intercept)
            predicted.append({"date": label(number), "value": round(value)})
            # Two points always fit a line exactly, so they say nothing about the error
            if n >= 3:
                margin = (
                    float(stats.t.ppf(0.975, n - 2))
                    * math.sqrt(missed / (n - 2))
                    * math.sqrt(1 + 1 / n + (x - mean_x) ** 2 / spread)
                )
                interval.append(
                    {
                        "date": label(number),
                        "upper": round(value + margin),
                        "lower": round(max(0.0, value - margin)),
                    },
                )

        return {
            "forecasts": [
                {
                    "id": str(uuid.uuid4()),
                    "title": "Projected Data Volume",
                    "metric": "Total Records",
                    "historical_data": [
                        {"date": label(number), "value": round(y)}
                        for number, y in zip(numbers, ys)
                    ],
                    "predicted_data": predicted,
                    "confidence_interval": interval,
                    # How well the line fits the past, in percent
                    "model_accuracy": (
                        round((1 - missed / variation) * 100, 1)
                        if n >= 3 and variation > 0
                        else None
                    ),
                    "slope_per_month": round(slope),
                },
            ],
        }

    async def _ask_ai(
        self, actor: User, prompt: str, *, feature: str, task_type: str, max_tokens: int,
    ) -> str:
        """Ask the configured AI provider, within the plan's quota."""
        await QuotaService(self.session).check_ai_quota(
            tenant_id_or_403(actor.tenant_id), estimated_tokens=max_tokens,
        )
        response = await LLMRouter(
            groq_api_key=settings.GROQ_API_KEY, gemini_api_key=settings.GEMINI_API_KEY,
        ).generate(
            prompt=prompt, task_type=task_type, temperature=0.4, max_tokens=max_tokens,
        )
        await record_ai_usage(
            self.session,
            response,
            tenant_id=tenant_id_or_403(actor.tenant_id),
            user_id=actor.id,
            feature=feature,
        )
        return response.content.strip()

    async def get_ai_insights(self, actor: User) -> dict[str, Any]:
        datasets = await self._resolve_datasets(actor)
        domain = self._detect_business_domain(datasets)

        if not datasets:
            return {
                "executive_summary": "No datasets found. Upload a dataset to receive AI-driven executive insights.",
                "insights": [
                    {
                        "id": str(uuid.uuid4()),
                        "type": "recommendation",
                        "content": "Start by uploading datasets to receive AI-driven executive insights.",
                    },
                ],
            }

        # Build a rich context summary from real dataset profiles
        ds_summary_lines = []
        for d in datasets[:6]:  # limit to 6 for prompt length
            line = f"- Dataset: '{d.name}' | Rows: {d.row_count or 0} | Cols: {d.column_count or 0} | Quality: {self._quality_text(d)}"
            if d.profile:
                numeric_cols = [
                    c
                    for c, i in self._get_columns_dict(d.profile).items()
                    if i.get("type") == "numeric"
                ]
                cat_cols = [
                    c
                    for c, i in self._get_columns_dict(d.profile).items()
                    if i.get("type") == "categorical"
                ]
                line += f" | Numeric cols: {numeric_cols[:4]} | Categorical cols: {cat_cols[:3]}"
            ds_summary_lines.append(line)

        ds_context = "\n".join(ds_summary_lines)
        total_rows = sum(d.row_count or 0 for d in datasets)
        low_quality = [
            d.name
            for d in datasets
            if d.data_quality_score is not None and d.data_quality_score < 80
        ]

        prompt = f"""You are a senior data analyst AI assistant for a business intelligence platform.
The user's business domain is: {domain}

Here is a summary of their data workspace ({len(datasets)} datasets, {total_rows:,} total rows):
{ds_context}

Low quality datasets (score < 80%): {low_quality or 'None'}

Generate a concise executive business intelligence report with:
1. A 2-sentence executive summary of the data ecosystem health and growth status.
2. Exactly 2-3 actionable "Key Discoveries" as bullet points. Each should be specific to their actual data (mention dataset names, row counts, column names, quality scores). Format each as: **[Discovery Type]:** [specific insight]. [Recommendation].

Keep the total response under 200 words. Be specific and data-driven. Do not use generic phrases."""

        executive_summary = f"Your {domain} data ecosystem currently spans {total_rows:,} records across {len(datasets)} datasets."
        insights = []

        try:
            raw = await self._ask_ai(
                actor, prompt, feature="analytics_insights", task_type="report", max_tokens=1000,
            )

            # Split into summary + bullet points — FIX: use same var name throughout
            lines = [line.strip() for line in raw.split("\n") if line.strip()]
            summary_lines = []
            in_bullets = False
            for line in lines:
                if line.startswith(("**", "- **", "* **", "•")):
                    in_bullets = True
                if in_bullets:
                    clean = line.lstrip("-•* ").strip()
                    if clean:
                        insight_type = "opportunity"
                        if any(
                            w in clean.lower()
                            for w in ["risk", "warning", "missing", "quality", "issue", "problem"]
                        ):
                            insight_type = "risk"
                        elif any(
                            w in clean.lower()
                            for w in ["recommend", "suggest", "improve", "optimize"]
                        ):
                            insight_type = "opportunity"
                        insights.append(
                            {
                                "id": str(uuid.uuid4()),
                                "type": insight_type,
                                "title": clean[:80],
                                "description": clean,
                                "content": clean,
                            },
                        )
                else:
                    summary_lines.append(line)

            if summary_lines:
                executive_summary = " ".join(summary_lines[:2])

        except Exception as e:
            logger.warning(f"[Analytics] AI insights not available: {e}")
            # Fallback: plain facts about the data
            quality = self._average_quality(datasets)
            if quality is not None:
                executive_summary = (
                    f"{executive_summary[:-1]} with an average quality score of {quality:.1f}%."
                )
            insights.append(
                {
                    "id": str(uuid.uuid4()),
                    "type": "opportunity",
                    "title": f"{domain} Data Opportunity",
                    "description": (
                        f"**{domain} Data Opportunity:** You have {len(datasets)} datasets with {total_rows:,} total rows. "
                        f"Combining them could yield new cross-functional insights. Recommendation: Run a cross-dataset join analysis."
                    ),
                    "content": (
                        f"**{domain} Data Opportunity:** You have {len(datasets)} datasets with {total_rows:,} total rows. "
                        f"Combining them could yield new cross-functional insights."
                    ),
                },
            )
            if low_quality:
                insights.append(
                    {
                        "id": str(uuid.uuid4()),
                        "type": "risk",
                        "title": "Data Quality Warning",
                        "description": (
                            f"**Data Quality Warning:** Datasets {low_quality} have quality scores below 80%. "
                            f"Missing or invalid values may impact forecast accuracy. Recommendation: Set up automated data cleaning."
                        ),
                        "content": f"Datasets {low_quality} have quality scores below 80%.",
                    },
                )

        if not insights:
            insights.append(
                {
                    "id": str(uuid.uuid4()),
                    "type": "opportunity",
                    "title": f"{domain} Opportunity",
                    "description": f"**{domain} Opportunity:** {len(datasets)} datasets with {total_rows:,} rows ready for analysis. Upload more data to unlock deeper cross-dataset insights.",
                    "content": f"{len(datasets)} datasets with {total_rows:,} rows ready for analysis.",
                },
            )

        return {"executive_summary": executive_summary, "insights": insights}

    async def chat_ai(
        self, actor: User, message: str, context: dict[str, Any] | None = None,
    ) -> str:
        datasets = await self._resolve_datasets(actor)
        domain = self._detect_business_domain(datasets)

        # Build context from real dataset profiles
        ds_context_parts = []
        for d in datasets[:5]:
            part = f"Dataset '{d.name}': {d.row_count or 0} rows, {d.column_count or 0} columns, quality {self._quality_text(d)}"
            if d.profile:
                numeric_cols = [
                    c
                    for c, i in self._get_columns_dict(d.profile).items()
                    if i.get("type") == "numeric"
                ]
                cat_cols = [
                    c
                    for c, i in self._get_columns_dict(d.profile).items()
                    if i.get("type") == "categorical"
                ]
                if numeric_cols:
                    part += f". Numeric: {', '.join(numeric_cols[:5])}"
                if cat_cols:
                    part += f". Categories: {', '.join(cat_cols[:3])}"
            ds_context_parts.append(part)

        ds_context = (
            "\n".join(ds_context_parts)
            if ds_context_parts
            else "No datasets uploaded yet."
        )
        total_rows = sum(d.row_count or 0 for d in datasets)

        system_prompt = f"""You are a concise, expert data analyst AI for a Business Intelligence platform.
The user's business domain is: {domain}
Total datasets: {len(datasets)} | Total records: {total_rows:,}

Available data:
{ds_context}

Answer the user's question in 2-4 sentences. Be specific and reference actual dataset names, column names, and numbers from the context above. 
Do not make up data. If you cannot answer from the context, say so and suggest what data they should upload."""

        # A failure is reported as a failure, not as an answer
        return await self._ask_ai(
            actor,
            f"{system_prompt}\n\nUser: {' '.join(message.split())}\nAnswer:",
            feature="analytics_chat",
            task_type="chat",
            max_tokens=500,
        )
