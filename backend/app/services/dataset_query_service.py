"""Builds and runs structured (no raw SQL) queries against a dataset."""

from typing import Any, Literal

import polars as pl
from pydantic import BaseModel

from app.services.ingestion.duckdb_engine import DuckDBEngine, quote_identifier

MAX_ROWS = 10_000

AGGREGATIONS = {
    "sum": "SUM(TRY_CAST({col} AS DOUBLE))",
    "avg": "AVG(TRY_CAST({col} AS DOUBLE))",
    "min": "MIN({col})",
    "max": "MAX({col})",
    "count": "COUNT({col})",
    "count_distinct": "COUNT(DISTINCT {col})",
}

COMPARISONS = {
    "eq": "=", "neq": "!=", "gt": ">", "gte": ">=", "lt": "<", "lte": "<=",
}


class QueryMetric(BaseModel):
    field: str
    aggregation: Literal["sum", "avg", "min", "max", "count", "count_distinct"] = "sum"


class QueryFilter(BaseModel):
    field: str
    operator: str = "eq"
    value: Any = None


class DatasetQueryService:
    @staticmethod
    def execute_query(df: pl.DataFrame, query: dict[str, Any]) -> dict[str, Any]:
        """Run {"dimensions", "metrics", "filters", "limit"} against df.

        A metric is a column name (summed) or {"field", "aggregation"}.
        Raises ValueError with a readable message when the query is not valid.
        """
        dimensions: list[str] = query.get("dimensions") or []
        metrics = [
            {"field": m, "aggregation": "sum"} if isinstance(m, str) else m
            for m in query.get("metrics") or []
        ]
        filters = query.get("filters") or []
        limit = query.get("limit") or 100

        if not dimensions and not metrics:
            raise ValueError("Query must contain at least one dimension or metric.")
        if limit > MAX_ROWS:
            raise ValueError(f"Query limit cannot exceed {MAX_ROWS:,} rows.")

        def column(name: str) -> str:
            if name not in df.columns:
                raise ValueError(f"Column '{name}' does not exist in this dataset.")
            return quote_identifier(name)

        group_by = [column(d) for d in dimensions]
        select = list(group_by)
        for metric in metrics:
            aggregation = str(metric.get("aggregation") or "sum").lower()
            if aggregation not in AGGREGATIONS:
                raise ValueError(f"Invalid aggregation: '{aggregation}'.")
            expression = AGGREGATIONS[aggregation].format(col=column(metric["field"]))
            alias = quote_identifier(f"{aggregation}_{metric['field']}")
            select.append(f"{expression} AS {alias}")

        params: dict[str, Any] = {}

        def param(value: Any) -> str:
            name = f"p{len(params)}"
            params[name] = value
            return f"${name}"

        where = [
            DatasetQueryService._condition(column(f["field"]), f, param)
            for f in filters
        ]

        sql = f"SELECT {', '.join(select)} FROM dataset"
        if where:
            sql += " WHERE " + " AND ".join(where)
        if group_by:
            sql += " GROUP BY " + ", ".join(group_by)
            if metrics:
                sql += f" ORDER BY {len(group_by) + 1} DESC NULLS LAST"

        return DuckDBEngine.execute_query(df=df, sql=sql, limit=limit, params=params)

    @staticmethod
    def _condition(col: str, query_filter: dict[str, Any], param) -> str:
        """SQL for one filter. Values are always passed as parameters."""
        operator = query_filter.get("operator") or "eq"
        value = query_filter.get("value")

        if operator in COMPARISONS:
            return f"{col} {COMPARISONS[operator]} {param(value)}"
        if operator in ("in", "not_in"):
            if not isinstance(value, list) or not value:
                raise ValueError(f"Filter '{operator}' needs a list of values.")
            keyword = "IN" if operator == "in" else "NOT IN"
            return f"{col} {keyword} ({', '.join(param(v) for v in value)})"
        if operator == "contains":
            return f"contains(lower(CAST({col} AS VARCHAR)), lower({param(str(value))}))"
        if operator == "starts_with":
            return (
                f"starts_with(lower(CAST({col} AS VARCHAR)), lower({param(str(value))}))"
            )
        if operator == "is_null":
            return f"{col} IS NULL"
        if operator == "is_not_null":
            return f"{col} IS NOT NULL"
        raise ValueError(f"Unsupported filter operator: '{operator}'.")
