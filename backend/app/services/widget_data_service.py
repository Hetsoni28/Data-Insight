"""Real values for dashboard widgets, calculated from the dataset's file."""

import asyncio
from collections import OrderedDict
from typing import Any

import polars as pl
from loguru import logger
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dataset import Dataset
from app.services.dataset import DatasetService
from app.services.ingestion.duckdb_engine import DuckDBEngine, quote_identifier

MAX_CHART_ROWS = 15
MAX_CACHED_WIDGETS = 2_000

# Results only, never files. A new file, size or update time makes a new key.
_cache: OrderedDict[tuple, list[list[Any]]] = OrderedDict()


def _metric_sql(metric: str | None, aggregation: str, columns: list[str]) -> str | None:
    """Same rules as the dashboard builder (LiveWidgetRenderer.tsx)."""
    if aggregation == "COUNT" and (not metric or metric not in columns):
        return "COUNT(*)"
    if metric not in columns:
        return None
    column = quote_identifier(metric)
    if aggregation == "COUNT":
        return f"COUNT({column})"
    number = f"TRY_CAST({column} AS DOUBLE)"
    if aggregation in ("AVG", "MIN", "MAX"):
        return f"{aggregation}({number})"
    # A text column cannot be added up: count it instead
    return f"COALESCE(SUM({number}), COUNT({column}))"


def _calculate(
    df: pl.DataFrame, dimension: str | None, metric: str | None, aggregation: str,
) -> list[list[Any]]:
    value = _metric_sql(metric, aggregation, df.columns)
    if value is None or (dimension is not None and dimension not in df.columns):
        return []
    if dimension is None:
        sql = f"SELECT {value} AS y FROM dataset"
    else:
        column = quote_identifier(dimension)
        sql = (
            f"SELECT {column} AS x, {value} AS y FROM dataset "
            f"WHERE {column} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC NULLS LAST, 1"
        )
    return DuckDBEngine.execute_query(df, sql, limit=MAX_CHART_ROWS)["rows"]


class WidgetDataService:
    """Use one instance per request: each file is loaded at most once."""

    def __init__(self, session: AsyncSession):
        self.datasets = DatasetService(session)
        self.frames: dict[Any, pl.DataFrame | None] = {}

    async def _frame(self, dataset: Dataset) -> pl.DataFrame | None:
        if dataset.id not in self.frames:
            try:
                self.frames[dataset.id] = await self.datasets.load_dataframe(dataset)
            except Exception as exc:
                logger.warning(f"[Widgets] Dataset {dataset.id} not readable: {exc}")
                self.frames[dataset.id] = None
        return self.frames[dataset.id]

    async def rows(
        self,
        dataset: Dataset,
        dimension: str | None,
        metric: str | None,
        aggregation: str,
    ) -> list[list[Any]]:
        """[[x, y], ...] or, without a dimension, [[y]]. Empty if not available."""
        key = (
            dataset.id, dataset.file_url, dataset.file_size_bytes, dataset.updated_at,
            dimension, metric, aggregation,
        )
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]

        df = await self._frame(dataset)
        if df is None:
            return []
        try:
            rows = await asyncio.to_thread(
                _calculate, df, dimension, metric, aggregation,
            )
        except Exception as exc:
            logger.warning(f"[Widgets] Query on dataset {dataset.id} failed: {exc}")
            return []
        _cache[key] = rows
        if len(_cache) > MAX_CACHED_WIDGETS:
            _cache.popitem(last=False)
        return rows
