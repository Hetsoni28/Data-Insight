"""Facts about a dataset, worked out by code from every row.

Every number in a workbook, PDF or report comes from here. AI may only put words
around these facts (see texts.py), never add a number of its own.

The figures use the rows as they were uploaded. Only exact double rows are counted
once and fully empty rows are left out. Empty cells stay empty: nothing is filled in.
"""

from __future__ import annotations

import calendar
import math
import re
from typing import Any

import numpy as np
import polars as pl

NUMERIC = (
    pl.Float32, pl.Float64, pl.Int8, pl.Int16, pl.Int32, pl.Int64,
    pl.UInt8, pl.UInt16, pl.UInt32, pl.UInt64,
)
# Numbers that name something rather than measure it
ID_NAME = re.compile(r"(^|[_\s-])(id|code|zip|pin|phone|mobile|year|no|number|index)$", re.I)
# Measures where only the average means something (a total of prices says nothing)
AVERAGE_NAME = re.compile(r"price|rate|percent|pct|score|age|ratio|margin|avg|average|mean|rating|temp", re.I)
# Which measure a business cares about most, in this order
MAIN_HINTS = ("revenue", "sales", "amount", "turnover", "income", "profit", "value", "total",
              "salary", "cost", "spend", "expense", "quantity", "qty", "units", "count")
DATE_FORMATS = ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%d/%m/%Y", "%m/%d/%Y",
                "%d-%m-%Y", "%Y/%m/%d", "%d.%m.%Y")
MAX_GROUPS = 12          # values listed per breakdown, the rest is "Other"
MAX_CATEGORIES = 50      # a column with more different values is not a category
FORECAST_MONTHS = 3
MIN_HISTORY = 6          # full months needed before a forecast is made


def num(value: Any) -> float:
    """A polars result as a plain number (polars types its results very broadly)."""
    return float(value) if value is not None else 0.0


def fmt(value: float | int | None, decimals: int = 2) -> str:
    """1,234 or 1,234.56; small numbers keep their meaning (0.034)."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return "—"
    if float(value).is_integer() and abs(value) >= 1:
        return f"{int(value):,}"
    if abs(value) < 1:
        return f"{value:.3g}"
    return f"{value:,.{decimals}f}"


def pct(part: float, whole: float) -> float:
    return round(part / whole * 100, 1) if whole else 0.0


def parse_dates(df: pl.DataFrame) -> pl.DataFrame:
    """Text columns that hold dates become dates, so trends and forecasts can use them."""
    changes = []
    for col in df.columns:
        if df[col].dtype != pl.Utf8:
            continue
        values = df[col].drop_nulls()
        if not len(values):
            continue
        sample = values.head(2000)
        for form in DATE_FORMATS:
            parsed = sample.str.strptime(pl.Datetime, form, strict=False)
            if parsed.null_count() <= len(sample) * 0.05:
                full = df[col].str.strptime(pl.Datetime, form, strict=False)
                whole_days = full.drop_nulls().dt.time().cast(pl.Utf8).eq("00:00:00").all()
                changes.append((full.dt.date() if whole_days else full).alias(col))
                break
    return df.with_columns(changes) if changes else df


def real_rows(df: pl.DataFrame) -> pl.DataFrame:
    """The uploaded rows, each exact double counted once, fully empty rows left out."""
    return df.unique(maintain_order=True).filter(~pl.all_horizontal(pl.all().is_null()))


def _measures(df: pl.DataFrame) -> list[dict[str, Any]]:
    out = []
    for col in df.columns:
        series = df[col]
        if series.dtype not in NUMERIC or ID_NAME.search(col):
            continue
        values = series.drop_nulls()
        if not len(values):
            continue
        # A whole number that is different in every row is a running number, not a measure
        if series.dtype not in (pl.Float32, pl.Float64) and values.n_unique() == len(df) and len(df) > 20:
            continue
        out.append({
            "column": col,
            "kind": "average" if AVERAGE_NAME.search(col) else "sum",
            "total": num(values.sum()),
            "average": num(values.mean()),
            "median": num(values.median()),
            "min": num(values.min()),
            "max": num(values.max()),
            "empty": int(series.null_count()),
        })
    return out


def _main_measure(measures: list[dict[str, Any]]) -> str | None:
    sums = [m["column"] for m in measures if m["kind"] == "sum"]
    for hint in MAIN_HINTS:
        for col in sums:
            if hint in col.lower():
                return col
    return sums[0] if sums else None


def _categories(df: pl.DataFrame) -> list[str]:
    return [c for c in df.columns if df[c].dtype in (pl.Utf8, pl.Boolean, pl.Categorical)
            and 2 <= df[c].drop_nulls().n_unique() <= MAX_CATEGORIES]


def _breakdown(df: pl.DataFrame, col: str, main: str | None) -> dict[str, Any]:
    aggs = [pl.len().alias("rows")]
    if main:
        aggs.append(pl.col(main).sum().alias("total"))
    grouped = df.group_by(pl.col(col).cast(pl.Utf8).fill_null("(empty)")).agg(aggs)
    grouped = grouped.sort("total" if main else "rows", descending=True)
    all_rows = len(df)
    all_total = num(df[main].sum()) if main else 0.0
    items = [{
        "value": str(row[col]), "rows": int(row["rows"]), "rows_pct": pct(row["rows"], all_rows),
        **({"total": float(row["total"] or 0), "total_pct": pct(float(row["total"] or 0), all_total)} if main else {}),
    } for row in grouped.iter_rows(named=True)]
    if len(items) > MAX_GROUPS:
        rest = items[MAX_GROUPS - 1:]
        other = {"value": f"Other ({len(rest)} values)", "rows": sum(i["rows"] for i in rest)}
        other["rows_pct"] = pct(other["rows"], all_rows)
        if main:
            other["total"] = sum(i["total"] for i in rest)
            other["total_pct"] = pct(other["total"], all_total)
        items = items[:MAX_GROUPS - 1] + [other]
    return {"column": col, "measure": main, "items": items}


def _months(df: pl.DataFrame, date_col: str, main: str | None) -> list[dict[str, Any]]:
    dated = df.filter(pl.col(date_col).is_not_null())
    if not len(dated):
        return []
    month = pl.col(date_col).dt.truncate("1mo").alias("_month")
    aggs = [pl.len().alias("rows")] + ([pl.col(main).sum().alias("total")] if main else [])
    grouped = dated.group_by(month).agg(aggs).sort("_month")
    last_day: Any = dated[date_col].max()
    out = []
    for row in grouped.iter_rows(named=True):
        start = row["_month"]
        out.append({
            "month": start.strftime("%Y-%m"), "label": start.strftime("%b %Y"), "rows": int(row["rows"]),
            "total": float(row["total"] or 0) if main else None, "partial": False,
        })
    # The newest month is only partly in the file when the data stops early in it
    if out and last_day is not None:
        days = calendar.monthrange(last_day.year, last_day.month)[1]
        out[-1]["partial"] = last_day.day < days - 2
    return out


def _change(months: list[dict[str, Any]], key: str) -> dict[str, Any] | None:
    full = [m for m in months if not m["partial"]]
    if len(full) >= 6:
        before, now = full[-6:-3], full[-3:]
    elif len(full) >= 2:
        before, now = full[:1], full[-1:]
    else:
        return None
    a = sum(m[key] for m in before)
    b = sum(m[key] for m in now)
    return {
        "before": a, "now": b, "before_label": _span(before), "now_label": _span(now),
        "percent": round((b - a) / abs(a) * 100, 1) if a else None,
    }


def _span(months: list[dict[str, Any]]) -> str:
    return months[0]["label"] if len(months) == 1 else f"{months[0]['label']} to {months[-1]['label']}"


def _forecast(months: list[dict[str, Any]], key: str) -> dict[str, Any]:
    full = [m for m in months if not m["partial"]]
    if len(full) < MIN_HISTORY:
        return {"reason": f"A forecast needs at least {MIN_HISTORY} full months of data; this file has {len(full)}."}
    y = np.array([m[key] for m in full], dtype=float)
    x = np.arange(len(y), dtype=float)
    slope, start = np.polyfit(x, y, 1)
    spread = float(np.std(y - (slope * x + start), ddof=1)) if len(y) > 2 else 0.0
    last = full[-1]["month"]
    year, month = int(last[:4]), int(last[5:])
    out = []
    for step in range(1, FORECAST_MONTHS + 1):
        month += 1
        if month > 12:
            year, month = year + 1, 1
        value = float(slope * (len(y) - 1 + step) + start)
        low, high = value - 1.96 * spread, value + 1.96 * spread
        if (y >= 0).all():
            value, low = max(value, 0.0), max(low, 0.0)
        out.append({"label": f"{calendar.month_abbr[month]} {year}", "value": value, "low": low, "high": high})
    return {
        "months": out, "history": len(full), "per_month": float(slope),
        "method": (f"A straight line through the totals of the last {len(full)} full months, continued "
                   f"{FORECAST_MONTHS} months. The range shows where 95% of past months fell around that line."),
    }


def _pairs(df: pl.DataFrame, measures: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cols = [m["column"] for m in measures][:12]
    out = []
    for i, a in enumerate(cols):
        for b in cols[i + 1:]:
            both = df.select([a, b]).drop_nulls()
            if len(both) < 10:
                continue
            r = both.select(pl.corr(a, b)).item()
            if r is not None and not math.isnan(r) and abs(r) >= 0.7:
                out.append({"a": a, "b": b, "r": round(num(r), 2)})
    return sorted(out, key=lambda p: -abs(p["r"]))[:5]


def _unusual(df: pl.DataFrame, measures: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for m in measures:
        col = m["column"]
        values = df[col].drop_nulls()
        if len(values) < 10:
            continue
        q1, q3 = values.quantile(0.25), values.quantile(0.75)
        if q1 is None or q3 is None:
            continue
        q1, q3 = num(q1), num(q3)
        if q3 == q1:
            continue
        # Far outside: more than three times the middle spread away from the middle half
        low, high = q1 - 3 * (q3 - q1), q3 + 3 * (q3 - q1)
        rows = df.filter((pl.col(col) < low) | (pl.col(col) > high))
        if len(rows):
            out.append({
                "column": col, "count": len(rows), "low": float(low), "high": float(high),
                "below": int((values < low).sum()), "above": int((values > high).sum()),
                "examples": rows.sort(col, descending=True).head(20).to_dicts(),
            })
    return out


def find_facts(df_uploaded: pl.DataFrame, name: str, quality_score: float | None = None,
               filled: dict[str, str] | None = None) -> dict[str, Any]:
    """Everything a report says about the data, from every row of the uploaded file."""
    df_uploaded = parse_dates(df_uploaded)
    df = real_rows(df_uploaded)
    cells = len(df_uploaded) * max(len(df_uploaded.columns), 1)
    empty_by_column = [
        {"column": c, "empty": int(df_uploaded[c].null_count()), "pct": pct(df_uploaded[c].null_count(), len(df_uploaded)),
         "filled_with": (filled or {}).get(c)}
        for c in df_uploaded.columns if df_uploaded[c].null_count()
    ]
    measures = _measures(df)
    main = _main_measure(measures)
    dates = [c for c in df.columns if df[c].dtype in (pl.Date, pl.Datetime)]
    date_col = dates[0] if dates else None
    months = _months(df, date_col, main) if date_col else []
    key = "total" if main else "rows"
    facts: dict[str, Any] = {
        "name": name,
        "rows_uploaded": len(df_uploaded),
        "rows": len(df),
        "columns": len(df_uploaded.columns),
        "double_rows": len(df_uploaded) - len(df_uploaded.unique()),
        "empty_cells": sum(e["empty"] for e in empty_by_column),
        "empty_pct": pct(sum(e["empty"] for e in empty_by_column), cells),
        "empty_by_column": sorted(empty_by_column, key=lambda e: -e["empty"]),
        "quality_score": quality_score,
        "measures": measures,
        "main": main,
        "date": date_col,
        "first_date": str(df[date_col].min()) if date_col else None,
        "last_date": str(df[date_col].max()) if date_col else None,
        "breakdowns": [_breakdown(df, c, main) for c in _categories(df)][:6],
        "months": months,
        "change": _change(months, key) if months else None,
        "forecast": _forecast(months, key) if months else {"reason": "There is no date column, so there is no forecast."},
        "pairs": _pairs(df, measures),
        "unusual": _unusual(df, measures),
        "column_kinds": {c: _kind(df[c]) for c in df.columns},
    }
    facts["findings"] = [_capital(text) for text in _findings(facts)]
    facts["todo"] = [_capital(text) for text in _todo(facts)]
    return facts


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _kind(series: pl.Series) -> str:
    if series.dtype in NUMERIC:
        return "Number"
    if series.dtype in (pl.Date, pl.Datetime):
        return "Date"
    if series.dtype == pl.Boolean:
        return "Yes or no"
    return "Text"


def _findings(f: dict[str, Any]) -> list[str]:
    main = f["main"]
    out = []
    measure = next((m for m in f["measures"] if m["column"] == main), None)
    if measure:
        out.append(f"All {main} together comes to {fmt(measure['total'])} over {fmt(f['rows'])} rows.")
    for b in f["breakdowns"][:3]:
        top = b["items"][0]
        if main and top.get("total_pct") is not None:
            text = f"{top['value']} has the most {main} by {b['column']}: {fmt(top['total'])}, which is {top['total_pct']}% of all."
            if top["total_pct"] >= 50:
                text += f" More than half comes from this one {b['column']}."
        else:
            text = f"{top['value']} is the most common {b['column']}: {fmt(top['rows'])} rows ({top['rows_pct']}%)."
        out.append(text)
    change = f["change"]
    if change and change["percent"] is not None:
        what = main or "The number of rows"
        word = "up" if change["percent"] >= 0 else "down"
        out.append(f"{what} in {change['now_label']} was {fmt(change['now'])}, "
                   f"{word} {abs(change['percent'])}% from {fmt(change['before'])} in {change['before_label']}.")
    full = [m for m in f["months"] if not m["partial"]]
    if main and len(full) >= 3:
        best = max(full, key=lambda m: m["total"])
        out.append(f"The best month for {main} was {best['label']} with {fmt(best['total'])}.")
    for p in f["pairs"][:2]:
        if p["r"] > 0:
            out.append(f"{p['a']} and {p['b']} rise and fall together (correlation {p['r']}).")
        else:
            out.append(f"When {p['a']} goes up, {p['b']} goes down (correlation {p['r']}).")
    for u in f["unusual"][:2]:
        if not u["below"]:
            out.append(f"{fmt(u['count'])} {u['column']} values are far above the usual values (more than {fmt(u['high'])}).")
        elif not u["above"]:
            out.append(f"{fmt(u['count'])} {u['column']} values are far below the usual values (less than {fmt(u['low'])}).")
        else:
            out.append(f"{fmt(u['count'])} {u['column']} values are far outside the usual range of {fmt(u['low'])} to {fmt(u['high'])}.")
    if f["empty_cells"]:
        worst = f["empty_by_column"][0]
        out.append(f"{fmt(f['empty_cells'])} cells were empty in the upload, most of them in {worst['column']} ({fmt(worst['empty'])}).")
    if f["double_rows"]:
        out.append(f"{fmt(f['double_rows'])} rows appeared twice in the file; each is counted once here.")
    return out


def _todo(f: dict[str, Any]) -> list[str]:
    main = f["main"]
    out = []
    change = f["change"]
    if main and change and change["percent"] is not None and change["percent"] <= -10:
        out.append(f"{main} fell {abs(change['percent'])}% in {change['now_label']}: look at what changed in that time.")
    for b in f["breakdowns"][:2]:
        top = b["items"][0]
        if main and (top.get("total_pct") or 0) >= 50:
            out.append(f"{top['value']} brings {top['total_pct']}% of all {main}: a change there moves the whole total, so watch it closely.")
    for u in f["unusual"][:2]:
        out.append(f"Check the {fmt(u['count'])} unusual {u['column']} values on the Unusual values sheet; they can be mistakes or real exceptions.")
    for e in f["empty_by_column"][:2]:
        out.append(f"Fill the {fmt(e['empty'])} empty {e['column']} cells at the source, so the totals are complete.")
    if f["double_rows"]:
        out.append(f"Find out why {fmt(f['double_rows'])} rows were entered twice.")
    if not f["date"]:
        out.append("Add a date to each row to see trends over time and a forecast.")
    return out[:5]


def allowed_numbers(facts: dict[str, Any]) -> list[float]:
    """Every number the facts contain. Texts may use only these."""
    found: list[float] = []

    def walk(value: Any) -> None:
        if isinstance(value, bool):
            return
        if isinstance(value, (int, float)):
            found.append(float(value))
        elif isinstance(value, str):
            found.extend(float(n.replace(",", "")) for n in re.findall(r"\d[\d,]*\.?\d*", value))
        elif isinstance(value, dict):
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk({k: v for k, v in facts.items() if k != "unusual"})
    walk([{k: v for k, v in u.items() if k != "examples"} for u in facts.get("unusual", [])])
    return found
