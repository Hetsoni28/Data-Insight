"""Data cleaning: the AI suggests fixes, the code checks each one against every row."""

import json
import logging
import re
from typing import Any, Dict, List

import polars as pl

from app.services.ai.router import LLMRouter

logger = logging.getLogger(__name__)

TEXT_ONLY = ("to_uppercase", "trim_whitespace")


def _typed(value: Any, dtype: pl.DataType) -> Any:
    """The fill value in the column's own type, or None when it does not fit.

    Filling a number column with "Unknown" would quietly turn it into text.
    """
    if value is None or isinstance(value, (dict, list)):
        return None
    try:
        out = pl.Series([value]).cast(dtype, strict=True)[0]
    except Exception:
        return None
    return out


def _count(mask: pl.Series) -> int:
    return int(mask.fill_null(False).sum())


class CleaningAgent:
    OPERATIONS = ("fill_null", "drop_null_rows", "drop_duplicates", "to_uppercase", "trim_whitespace")

    SYSTEM_PROMPT = """You are an expert Data Engineer.
Analyze the provided dataset columns and a sample of rows.
Suggest data cleaning operations to improve data quality.
Valid operations are:
- 'fill_null' : Replace empty cells with a default (requires 'value', of the column's type).
- 'drop_null_rows' : Drop entire rows if this column is empty.
- 'drop_duplicates' : Drop duplicate rows across the whole dataset (column field is '*').
- 'to_uppercase' : Convert a text column to uppercase.
- 'trim_whitespace' : Trim spaces around the text in a text column.

Output pure JSON only, as an object with an "operations" list:
{"operations": [
  {"column": "status", "operation": "fill_null", "value": "Unknown"},
  {"column": "*", "operation": "drop_duplicates"}
]}
"""

    def __init__(self, router: LLMRouter | None = None):
        # Only suggest_cleaning asks the AI; applying operations needs no router
        self.router = router
        self.last_response = None  # the AI call behind the last suggestions, for usage tracking
        self.applied = 0  # how many operations the last apply_operations really ran

    # ── Checking ────────────────────────────────────────────────────────────

    def check(self, df: pl.DataFrame, op: Any) -> Dict[str, Any] | None:
        """The operation with a reason counted from every row, or None if it does not fit."""
        if not isinstance(op, dict) or op.get("operation") not in self.OPERATIONS:
            return None
        operation, column, rows = op["operation"], op.get("column"), df.height

        if operation == "drop_duplicates":
            twice = rows - df.unique().height
            if not twice:
                return None
            return {"column": "*", "operation": operation,
                    "reason": f"{twice:,} of {rows:,} rows are exact copies of another row."}

        if not isinstance(column, str) or column not in df.columns:
            return None
        series = df[column]

        if operation in ("fill_null", "drop_null_rows"):
            empty = series.null_count()
            if not empty:
                return None
            reason = f"{empty:,} of {rows:,} rows are empty in this column."
            if operation == "drop_null_rows":
                return {"column": column, "operation": operation, "reason": reason}
            value = _typed(op.get("value"), series.dtype)
            if value is None:
                return None
            return {"column": column, "operation": operation, "value": value, "reason": reason}

        # to_uppercase and trim_whitespace only work on text
        if series.dtype != pl.String:
            return None
        if operation == "trim_whitespace":
            changed = _count(series != series.str.strip_chars())
            what = "have spaces before or after the text"
        else:
            changed = _count(series != series.str.to_uppercase())
            what = "are not in capital letters"
        if not changed:
            return None
        return {"column": column, "operation": operation, "reason": f"{changed:,} cells {what}."}

    def found(self, df: pl.DataFrame) -> List[Dict[str, Any]]:
        """Problems the code can prove without the AI."""
        ops: List[Any] = [{"operation": "drop_duplicates"}]
        for column, dtype in df.schema.items():
            if dtype == pl.String:
                ops.append({"column": column, "operation": "trim_whitespace"})
                ops.append({"column": column, "operation": "fill_null", "value": "Unknown"})
        return [ok for ok in (self.check(df, op) for op in ops) if ok]

    # ── Suggesting ──────────────────────────────────────────────────────────

    async def _ask_ai(self, df: pl.DataFrame) -> List[Any]:
        if self.router is None:
            raise RuntimeError("CleaningAgent needs an LLMRouter to suggest cleaning.")
        columns = "\n".join(f" - {name} ({dtype})" for name, dtype in df.schema.items())
        prompt = (
            f"Columns:\n{columns}\n\nSample rows:\n"
            f"{json.dumps(df.head(50).to_dicts(), default=str)}\n\n"
            "Suggest 3 to 5 cleaning operations."
        )
        response = await self.router.generate(
            prompt=prompt, task_type="cleaning", system_instruction=self.SYSTEM_PROMPT,
            temperature=0.0, json_mode=True,
        )
        self.last_response = response
        raw = response.content.strip()
        if raw.startswith("``"):
            raw = re.sub(r"^`+(?:json)?\s*", "", raw)
            raw = re.sub(r"\s*`+$", "", raw)
        try:
            parsed = json.loads(raw)
        except Exception as e:
            logger.error(f"Failed to parse cleaning suggestions: {e}")
            return []
        # JSON mode often wraps the list: {"operations": [...]}; a lone operation is fine too
        if isinstance(parsed, dict):
            lists = [v for v in parsed.values() if isinstance(v, list)]
            parsed = lists[0] if lists else [parsed]
        return parsed if isinstance(parsed, list) else []

    async def suggest_cleaning(self, df: pl.DataFrame, schema_info: Dict[str, Any] | None = None) -> List[Dict[str, Any]]:
        """Fixes for df. Pass every row: each fix is checked and counted against them."""
        try:
            wanted = await self._ask_ai(df)
        except Exception as e:
            logger.warning(f"AI cleaning suggestions failed, using checks only: {e}")
            wanted = []
        ops, seen = [], set()
        for op in [*(self.check(df, one) for one in wanted), *self.found(df)]:
            key = op and (op["column"], op["operation"])
            if op and key not in seen:
                seen.add(key)
                ops.append(op)
        return ops

    # ── Applying ────────────────────────────────────────────────────────────

    def apply_operations(self, df: pl.DataFrame, operations: List[Dict[str, Any]]) -> pl.DataFrame:
        """Runs each operation that still fits the data; the rest are skipped."""
        self.applied = 0
        for wanted in operations:
            op = self.check(df, wanted)
            if not op:
                continue
            col, operation = op["column"], op["operation"]
            if operation == "drop_duplicates":
                df = df.unique(maintain_order=True)
            elif operation == "drop_null_rows":
                df = df.filter(pl.col(col).is_not_null())
            elif operation == "fill_null":
                df = df.with_columns(pl.col(col).fill_null(pl.lit(op["value"], dtype=df.schema[col])))
            elif operation == "to_uppercase":
                df = df.with_columns(pl.col(col).str.to_uppercase())
            elif operation == "trim_whitespace":
                df = df.with_columns(pl.col(col).str.strip_chars())
            self.applied += 1
        return df
