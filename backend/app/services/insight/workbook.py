"""One plain workbook for every download: the dataset file and every report kind.

The look follows the website: white sheets, thin grey lines, one green accent.
Every sheet uses the same grid: a narrow margin column, then content that starts on
one left edge, rows of one height and a little space inside each cell.
Every number comes from facts.py; the words come from texts.py. Each report kind
shows only the sheets that fit it (see SHEETS).
"""

from __future__ import annotations

import io
import math
from datetime import date, datetime, timezone
from typing import Any, Callable, Sequence

import polars as pl
import xlsxwriter

from app.services.insight.facts import fmt, parse_dates, real_rows


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


INK = "#111827"
SOFT = "#4b5563"
MUTED = "#6b7280"
LINE = "#e5e7eb"
FAINT = "#f1f2f4"
HEAD = "#f9fafb"
GREEN = "#047857"
GREEN_SOFT = "#6ee7b7"
FONT = "Calibri"
MAX_DATA_ROWS = 1_000_000   # Excel stops at 1,048,576 rows

# The grid, in points: Excel draws one point as 4/3 of a pixel
ROW = 20
HEAD_ROW = 24
GAP = 12
PX = 4 / 3

SHEETS = {
    "excel": ["summary", "breakdown", "time", "numbers", "unusual", "quality", "columns", "data"],
    "dataset": ["summary", "breakdown", "time", "numbers", "unusual", "quality", "columns", "data"],
    "executive": ["summary", "breakdown", "time", "numbers"],
    "ai-insight": ["summary", "breakdown", "time", "numbers", "unusual", "quality", "columns"],
    "forecast": ["summary", "time", "numbers"],
    "dashboard": ["summary", "breakdown", "time"],
}
NAMES = {
    "summary": ("Summary", "Key numbers, what the data shows and what to do"),
    "breakdown": ("Breakdown", "Totals for each group, with charts"),
    "time": ("Over time", "Month by month, and the forecast"),
    "numbers": ("Numbers", "Total, average, lowest and highest of each number column"),
    "unusual": ("Unusual values", "Values far away from the rest, to check"),
    "quality": ("Data quality", "Empty cells and double rows in the upload"),
    "columns": ("Columns", "What each column holds"),
    "data": ("Data", "Every row of the file"),
}
NUMBER_FORMATS = {"money": "#,##0.00", "count": "#,##0", "percent": '0.0"%"', "ratio": "0.00",
                  "day": "yyyy-mm-dd", "stamp": "yyyy-mm-dd hh:mm"}
RIGHT = {"money", "count", "percent", "ratio", "mark"}


class _Styles:
    def __init__(self, wb: xlsxwriter.Workbook):
        self._wb, self._cache = wb, {}
        self.title = self.get(font_size=20, bold=True, valign="vcenter")
        self.sub = self.get(font_color=MUTED, valign="vcenter")
        self.section = self.get(font_size=13, bold=True, bottom=1, bottom_color=LINE, valign="vcenter")
        self.text = self.get(text_wrap=True, valign="top")
        self.soft = self.get(font_color=SOFT, text_wrap=True, valign="top")
        self.note = self.get(font_size=9, font_color=MUTED, italic=True, text_wrap=True, valign="top")
        self.mark = self.get(font_color=GREEN, bold=True, align="right", valign="top")
        self.link = self.get(font_color=GREEN, underline=1, valign="vcenter", indent=1, bottom=1, bottom_color=FAINT)
        self.link_about = self.get(font_color=SOFT, valign="vcenter", bottom=1, bottom_color=FAINT)
        box = {"left": 1, "right": 1, "left_color": LINE, "right_color": LINE}
        self.card_label = self.get(font_size=9, font_color=MUTED, valign="bottom", indent=1,
                                   top=1, top_color=LINE, **box)
        self.card_value = {kind: self.get(font_size=18, bold=True, align="left", valign="top", indent=1,
                                          bottom=1, bottom_color=LINE, num_format=number, **box)
                           for kind, number in (("count", "#,##0"), ("money", "#,##0.00"),
                                                ("change", '+0.0"%";-0.0"%";0.0"%"'), ("text", "@"))}

    def get(self, **extra: Any):
        key = tuple(sorted(extra.items()))
        if key not in self._cache:
            self._cache[key] = self._wb.add_format({"font_name": FONT, "font_size": 10, "font_color": INK, **extra})
        return self._cache[key]

    def head(self, kind: str):
        return self.get(bold=True, font_color=SOFT, bg_color=HEAD, top=1, top_color=LINE, bottom=1, bottom_color=LINE,
                        valign="vcenter", indent=1, text_wrap=True, align="right" if kind in RIGHT else "left")

    def cell(self, kind: str, total: bool = False):
        extra: dict[str, Any] = {"valign": "vcenter", "indent": 1, "bottom": 1, "bottom_color": FAINT}
        if kind in NUMBER_FORMATS:
            extra["num_format"] = NUMBER_FORMATS[kind]
        extra["align"] = "right" if kind in RIGHT else "left"
        if kind == "muted":
            extra["font_color"] = MUTED
        if kind == "wrap":
            extra["text_wrap"] = True
        if kind == "mark":
            extra.update(num_format=NUMBER_FORMATS["money"], align="right", bold=True, font_color=GREEN)
        if total:
            extra.update(bold=True, top=1, top_color=LINE, bottom=1, bottom_color=LINE)
        return self.get(**extra)


def build_workbook(df_uploaded: pl.DataFrame, facts: dict[str, Any], texts: dict[str, Any],
                   kind: str = "excel", title: str | None = None) -> bytes:
    """The workbook as bytes. df_uploaded is the file as uploaded, not a cleaned copy."""
    parts = SHEETS.get(kind, SHEETS["excel"])
    buffer = io.BytesIO()
    wb = xlsxwriter.Workbook(buffer, {"in_memory": True, "nan_inf_to_errors": True,
                                      "default_date_format": "yyyy-mm-dd"})
    wb.set_properties({"title": title or facts["name"], "author": "Data Insight",
                       "comments": f"Calculated from all {facts['rows']} rows"})
    st = _Styles(wb)
    df = real_rows(parse_dates(df_uploaded))
    builders: dict[str, Callable[..., None]] = {
        "summary": lambda ws: _summary(ws, st, facts, texts, parts, title),
        "breakdown": lambda ws: _breakdown(wb, ws, st, facts),
        "time": lambda ws: _time(wb, ws, st, facts),
        "numbers": lambda ws: _numbers(ws, st, facts),
        "unusual": lambda ws: _unusual(ws, st, facts),
        "quality": lambda ws: _quality(ws, st, facts),
        "columns": lambda ws: _columns(ws, st, facts, texts, df),
        "data": lambda ws: _data(ws, st, df),
    }
    for part in parts:
        ws = wb.add_worksheet(NAMES[part][0])
        ws.hide_gridlines(2)
        ws.set_default_row(16)
        # Printing: across, the whole width on one page, page numbers at the bottom
        ws.set_landscape()
        ws.set_paper(9)
        ws.fit_to_pages(1, 0)
        ws.set_margins(left=0.4, right=0.4, top=0.5, bottom=0.6)
        ws.set_footer(f"&L&8{facts['name']}&R&8Page &P of &N")
        if part == "summary":
            ws.set_tab_color(GREEN)
        builders[part](ws)
    wb.close()
    return buffer.getvalue()


# ── Layout pieces ───────────────────────────────────────────────────────────

def _widths(ws, widths: Sequence[float]) -> None:
    """Column widths from column A on. Column A is always the narrow margin."""
    for i, width in enumerate([2.0, *widths]):
        ws.set_column(i, i, width)


def _head(ws, st: _Styles, title: str, sub: str, col: int = 1) -> int:
    ws.set_row(0, 12)
    ws.set_row(1, 32)
    ws.write(1, col, title, st.title)
    ws.set_row(2, 18)
    ws.write(2, col, sub, st.sub)
    ws.set_row(3, GAP)
    return 4


def _section(ws, st: _Styles, row: int, text: str, first: int, last: int) -> int:
    ws.set_row(row, 26)
    for c in range(first, last + 1):
        ws.write_blank(row, c, None, st.section)
    ws.write(row, first, text, st.section)
    ws.set_row(row + 1, 8)
    return row + 2


def _gap(ws, row: int, height: float = GAP) -> int:
    ws.set_row(row, height)
    return row + 1


def _para(ws, st: _Styles, row: int, text: str, first: int, last: int, chars: int, style=None) -> int:
    lines = sum(max(1, math.ceil(len(part) / chars)) for part in str(text).split("\n"))
    if first == last:
        ws.write(row, first, text, style or st.text)
    else:
        ws.merge_range(row, first, row, last, text, style or st.text)
    ws.set_row(row, 14 * lines + 4)
    return row + 1


def _kind_of(value: Any, kind: str) -> str:
    if kind != "auto":
        return kind
    if isinstance(value, bool) or value is None:
        return "text"
    if isinstance(value, int):
        return "count"
    if isinstance(value, float):
        return "money"
    if isinstance(value, datetime):
        return "stamp"
    if isinstance(value, date):
        return "day"
    return "text"


def _put(ws, row: int, col: int, span: int, value: Any, style) -> None:
    if span > 1:
        ws.merge_range(row, col, row, col + span - 1, None, style)
    if value is None or (isinstance(value, float) and (math.isnan(value) or math.isinf(value))):
        ws.write_blank(row, col, None, style)
    elif isinstance(value, bool):
        ws.write_string(row, col, "Yes" if value else "No", style)
    elif isinstance(value, (int, float)):
        ws.write_number(row, col, value, style)
    elif isinstance(value, datetime):
        ws.write_datetime(row, col, value.replace(tzinfo=None), style)
    elif isinstance(value, date):
        ws.write_datetime(row, col, datetime(value.year, value.month, value.day), style)
    else:
        ws.write_string(row, col, str(value)[:32000], style)


def _table(ws, st: _Styles, row: int, col: int, cols: list[tuple], rows: list[list[Any]],
           total: list[Any] | None = None) -> int:
    """A table. Each column is (header, kind) or (header, kind, span) or (header, kind, span, chars):
    span merges cells across columns, chars is the line length of a wrapping column."""
    cols = [(tuple(c) + (1, 0))[:4] if len(c) == 2 else (tuple(c) + (0,))[:4] for c in cols]
    ws.set_row(row, HEAD_ROW)
    c = col
    for i, (header, kind, span, _) in enumerate(cols):
        first = next((r[i] for r in rows if r[i] is not None), None)
        _put(ws, row, c, span, header, st.head(_kind_of(first, kind)))
        c += span
    body = rows + ([total] if total else [])
    for n, values in enumerate(body, start=1):
        is_total = total is not None and n == len(body)
        lines = 1
        c = col
        for (header, kind, span, chars), value in zip(cols, values):
            if kind == "wrap" and chars and value:
                lines = max(lines, math.ceil(len(str(value)) / chars))
            _put(ws, row + n, c, span, value, st.cell(_kind_of(value, kind), is_total))
            c += span
        ws.set_row(row + n, ROW if lines == 1 else 14 * lines + 6)
    return row + len(body) + 1


def _table_height(rows: int) -> float:
    """Height of a table in pixels, header included, for lining charts up with it."""
    return (HEAD_ROW + ROW * rows) * PX


def _chart_look(chart, title: str | None = None) -> None:
    font = {"name": FONT, "size": 9, "color": MUTED}
    if title:
        chart.set_title({"name": title, "name_font": {"name": FONT, "size": 11, "bold": True, "color": INK},
                         "overlay": False})
    else:
        chart.set_title({"none": True})
    chart.set_chartarea({"border": {"color": LINE}, "fill": {"color": "#FFFFFF"}})
    chart.set_plotarea({"border": {"none": True}})
    chart.set_x_axis({"num_font": font, "line": {"color": LINE}, "major_tick_mark": "none"})
    chart.set_y_axis({"num_font": font, "line": {"none": True}, "major_tick_mark": "none",
                      "major_gridlines": {"visible": True, "line": {"color": FAINT}}, "num_format": "#,##0"})


def _ticks(top: float) -> dict[str, float]:
    """A round axis step and end, so there are at most five labels."""
    if top <= 0:
        return {}
    raw = top / 4
    power = 10 ** math.floor(math.log10(raw))
    step = next(m * power for m in (1, 2, 2.5, 5, 10) if m * power >= raw)
    return {"major_unit": step, "max": math.ceil(top / step) * step}


def _show(value: Any) -> str:
    if isinstance(value, float):
        return f"{value:,.2f}".rstrip("0").rstrip(".")
    return str(value)


# ── Sheets ──────────────────────────────────────────────────────────────────

def _summary(ws, st: _Styles, f: dict[str, Any], t: dict[str, Any], parts: list[str], title: str | None) -> None:
    # A margin, a narrow column for list numbers, then 8 even columns for the content
    _widths(ws, [4] + [14] * 8)
    first, last, chars = 2, 9, 118
    made = datetime.now(timezone.utc).strftime("%d %b %Y")
    row = _head(ws, st, title or f["name"], f"Made by Data Insight on {made}, from all {fmt(f['rows'])} rows of {f['name']}",
                col=first)

    cards: list[tuple[str, Any, str]] = [("Rows", f["rows"], "count"), ("Columns", f["columns"], "count")]
    main = next((m for m in f["measures"] if m["column"] == f["main"]), None)
    if main:
        cards.append((f"Total {main['column']}", main["total"], "money"))
    change = f.get("change")
    if change and change.get("percent") is not None:
        cards.append((f"Change, {change['now_label']}", change["percent"], "change"))
    if f["first_date"]:
        cards += [("First date", f["first_date"], "text"), ("Last date", f["last_date"], "text")]
    cards += [("Empty cells", f["empty_cells"], "count"), ("Double rows", f["double_rows"], "count")]
    row = _section(ws, st, row, "Key numbers", first, last)
    # Four boxed cards to a row, each two columns wide, side by side like the website
    for i, (label, value, kind) in enumerate(cards):
        r, c = row + (i // 4) * 2, first + (i % 4) * 2
        ws.set_row(r, 22)
        ws.set_row(r + 1, 34)
        ws.merge_range(r, c, r, c + 1, label, st.card_label)
        _put(ws, r + 1, c, 2, value, st.card_value[kind])
    row = _gap(ws, row + math.ceil(len(cards) / 4) * 2, 18)

    if t.get("by_ai") and t.get("executive_summary"):
        row = _section(ws, st, row, "In short", first, last)
        row = _gap(ws, _para(ws, st, row, t["executive_summary"], first, last, chars), 18)

    for heading, items in (("What the data shows", t.get("insights") or f["findings"]),
                           ("What to do", t.get("recommendations") or f["todo"])):
        if not items:
            continue
        row = _section(ws, st, row, heading, first, last)
        for n, item in enumerate(items, start=1):
            ws.write(row, first - 1, f"{n}.", st.mark)
            row = _para(ws, st, row, item, first, last, chars)
        row = _gap(ws, row, 18)

    row = _section(ws, st, row, "In this workbook", first, last)
    for part in parts[1:]:
        name, about = NAMES[part]
        ws.set_row(row, ROW)
        ws.merge_range(row, first, row, first + 1, None, st.link)
        ws.write_url(row, first, f"internal:'{name}'!A1", st.link, name)
        ws.merge_range(row, first + 2, row, last, about, st.link_about)
        row += 1
    row = _gap(ws, row, 18)
    how = (f"Every number here is calculated by code from all {fmt(f['rows'])} rows of the file"
           + (f" ({fmt(f['double_rows'])} double rows counted once)" if f["double_rows"] else "")
           + ". Empty cells stay empty: nothing was guessed. ")
    how += ("AI wrote the wording, and every sentence was checked against these numbers."
            if t.get("by_ai") else "The sentences were written from these numbers.")
    _para(ws, st, row, how, first, last, chars + 10, st.note)
    ws.activate()


def _breakdown(wb, ws, st: _Styles, f: dict[str, Any]) -> None:
    main = f["main"]
    # Table in B to F, a gap, then the chart from H
    _widths(ws, [24, 11, 11, 16, 12, 3] + [10] * 7)
    row = _head(ws, st, "Breakdown", f"Each group's share of {main} and of the rows" if main else "How the rows split into groups")
    if not f["breakdowns"]:
        _para(ws, st, row, "This file has no column with a small set of repeating values (like region or product), "
                           "so there is nothing to group by.", 1, 6, 90, st.soft)
        return
    sheet = NAMES["breakdown"][0]
    for b in f["breakdowns"]:
        col = b["column"]
        row = _section(ws, st, row, _cap(f"{main} by {col}") if main else f"Rows by {col}", 1, 13)
        top = row
        cols: list[tuple] = [(_cap(col), "text"), ("Rows", "count"), ("% of rows", "percent")]
        cols += [(f"Total {main}", "money"), (f"% of {main}", "percent")] if main else []
        values = [[i["value"], i["rows"], i["rows_pct"]] + ([i["total"], i["total_pct"]] if main else [])
                  for i in b["items"]]
        total = ["Total", f["rows"], 100.0] + ([sum(i["total"] for i in b["items"]), 100.0] if main else [])
        end = _table(ws, st, row, 1, cols, values, total)

        chart = wb.add_chart({"type": "bar"})
        value_col = 4 if main else 2
        chart.add_series({
            "categories": [sheet, top + 1, 1, top + len(values), 1],
            "values": [sheet, top + 1, value_col, top + len(values), value_col],
            "fill": {"color": GREEN}, "border": {"none": True}, "gap": 70,
        })
        _chart_look(chart)
        chart.set_legend({"none": True})
        # Biggest group on top, the value axis at the bottom and starting at zero
        chart.set_y_axis({"reverse": True, "crossing": "max", "num_font": {"name": FONT, "size": 9, "color": SOFT},
                          "line": {"color": LINE}, "major_tick_mark": "none"})
        top_value = max((v[value_col - 1] for v in values), default=0)
        chart.set_x_axis({"num_font": {"name": FONT, "size": 9, "color": MUTED}, "line": {"none": True},
                          "major_tick_mark": "none", "num_format": "#,##0", "min": 0, **_ticks(top_value),
                          "major_gridlines": {"visible": True, "line": {"color": FAINT}}})
        # The chart starts on the header row and is exactly as tall as the table
        height = max(_table_height(len(values) + 1), 150)
        chart.set_size({"width": 470, "height": round(height)})
        ws.insert_chart(top, 7, chart, {"object_position": 1})
        extra = max(0, math.ceil((height - _table_height(len(values) + 1)) / (ROW * PX)))
        for r in range(end, end + extra):
            ws.set_row(r, ROW)
        row = _gap(ws, end + extra, 18)


def _time(wb, ws, st: _Styles, f: dict[str, Any]) -> None:
    main = f["main"]
    what = main or "rows"
    _widths(ws, [14, 16, 16, 16, 16, 3] + [10] * 8)
    row = _head(ws, st, "Over time", f"{_cap(what)} each month, from {f['first_date']} to {f['last_date']}" if f["date"]
                else "Month by month")
    if not f["months"]:
        _para(ws, st, row, "This file has no date column, so it cannot show change over time or a forecast. "
                           "Add a date to each row to see both.", 1, 5, 80, st.soft)
        return
    change = f.get("change")
    if change and change.get("percent") is not None:
        word = "up" if change["percent"] >= 0 else "down"
        row = _gap(ws, _para(ws, st, row, f"{_cap(what)} in {change['now_label']} was {fmt(change['now'])}, {word} "
                                          f"{abs(change['percent'])}% from {fmt(change['before'])} in {change['before_label']}.",
                             1, 14, 150), 18)

    row = _section(ws, st, row, "Each month", 1, 14)
    top = row
    key = "total" if main else "rows"
    cols: list[tuple] = [("Month", "text"), ("Rows", "count")]
    cols += [(f"Total {main}", "money")] if main else []
    cols.append(("Note", "muted", 2 if main else 3))
    values = [[m["label"], m["rows"]] + ([m["total"]] if main else []) + ["Part of the month only" if m["partial"] else None]
              for m in f["months"]]
    end = _table(ws, st, row, 1, cols, values)

    forecast = f.get("forecast") or {}
    months = [m for m in f["months"] if not m["partial"]]
    sheet = NAMES["time"][0]
    # The chart reads its own small table, in hidden columns: full months, then the forecast
    chart_col = 20
    ws.set_column(chart_col, chart_col + 2, 12, None, {"hidden": True})
    ws.write_row(top, chart_col, ["Month", "Actual", "Forecast"])
    for i, m in enumerate(months, start=1):
        ws.write_string(top + i, chart_col, m["label"])
        ws.write_number(top + i, chart_col + 1, m[key])
    ahead = forecast.get("months") or []
    if ahead and months:
        ws.write_number(top + len(months), chart_col + 2, months[-1][key])
        for i, m in enumerate(ahead, start=len(months) + 1):
            ws.write_string(top + i, chart_col, m["label"])
            ws.write_number(top + i, chart_col + 2, m["value"])
    last = top + len(months) + len(ahead)
    chart = wb.add_chart({"type": "line"})
    chart.add_series({"name": "Actual", "categories": [sheet, top + 1, chart_col, last, chart_col],
                      "values": [sheet, top + 1, chart_col + 1, last, chart_col + 1],
                      "line": {"color": GREEN, "width": 2.25}, "marker": {"type": "none"}})
    if ahead:
        chart.add_series({"name": "Forecast", "categories": [sheet, top + 1, chart_col, last, chart_col],
                          "values": [sheet, top + 1, chart_col + 2, last, chart_col + 2],
                          "line": {"color": GREEN_SOFT, "width": 2.25, "dash_type": "dash"}, "marker": {"type": "none"}})
    chart.show_blanks_as("gap")
    chart.show_hidden_data()
    _chart_look(chart, f"{_cap(what)} each month")
    chart.set_legend({"position": "top", "font": {"name": FONT, "size": 9, "color": SOFT}} if ahead else {"none": True})
    height = min(max(_table_height(len(values)), 260), 380)
    chart.set_size({"width": 600, "height": round(height)})
    ws.insert_chart(top, 7, chart, {"object_position": 1})
    extra = max(0, math.ceil((height - _table_height(len(values))) / (ROW * PX)))
    for r in range(end, end + extra):
        ws.set_row(r, ROW)
    row = _gap(ws, end + extra, 18)

    row = _section(ws, st, row, "Forecast", 1, 14)
    if not ahead:
        _para(ws, st, row, forecast.get("reason") or "There is no forecast for this file.", 1, 5, 80, st.soft)
        return
    row = _table(ws, st, row, 1, [("Month", "text"), (f"Expected {what}", "money"), ("Low", "money"), ("High", "money")],
                 [[m["label"], m["value"], m["low"], m["high"]] for m in ahead])
    row = _gap(ws, row)
    row = _para(ws, st, row, f"How: {forecast['method']}", 1, 14, 190, st.note)
    _para(ws, st, row, "A forecast shows where the past trend leads. It cannot know about new events, so use the range, "
                       "not only the middle number.", 1, 14, 190, st.note)


def _numbers(ws, st: _Styles, f: dict[str, Any]) -> None:
    _widths(ws, [22] + [15] * 6)
    row = _head(ws, st, "Numbers", "Each number column, worked out from every row")
    if not f["measures"]:
        _para(ws, st, row, "This file has no number columns to add up.", 1, 7, 100, st.soft)
        return
    row = _section(ws, st, row, "Number columns", 1, 7)
    rows = [[m["column"], m["total"] if m["kind"] == "sum" else None, m["average"], m["median"], m["min"], m["max"], m["empty"]]
            for m in f["measures"]]
    row = _table(ws, st, row, 1, [("Column", "text"), ("Total", "money"), ("Average", "money"), ("Middle value", "money"),
                                  ("Lowest", "money"), ("Highest", "money"), ("Empty cells", "count")], rows)
    if any(m["kind"] == "average" for m in f["measures"]):
        row = _para(ws, st, _gap(ws, row, 8), "No total is shown for prices, rates and scores: adding them up says "
                                              "nothing. Use the average.", 1, 7, 110, st.note)
    if f["pairs"]:
        row = _section(ws, st, _gap(ws, row, 18), "Columns that move together", 1, 7)
        _table(ws, st, row, 1, [("Column", "text"), ("With", "text"), ("Correlation", "ratio"), ("What it means", "muted", 4)],
               [[p["a"], p["b"], p["r"], "They rise and fall together" if p["r"] > 0 else "When one goes up, the other goes down"]
                for p in f["pairs"]])


def _unusual(ws, st: _Styles, f: dict[str, Any]) -> None:
    columns = list(f["unusual"][0]["examples"][0].keys()) if f["unusual"] and f["unusual"][0]["examples"] else []
    widths = []
    for c in columns:
        sample = [len(_show(e.get(c))) for u in f["unusual"] for e in u["examples"] if e.get(c) is not None]
        widths.append(min(max([len(str(c)) + 4] + [n + 4 for n in sample] + [12]), 30))
    _widths(ws, widths or [16] * 6)
    last = max(len(columns), 6)
    row = _head(ws, st, "Unusual values", "Values much higher or lower than the rest of their column")
    if not f["unusual"]:
        _para(ws, st, row, "No value is far away from the rest of its column.", 1, last, 90, st.soft)
        return
    row = _gap(ws, _para(ws, st, row, "A value is unusual when it is more than three times the spread of the middle half "
                                      "away from that middle half. It can be a typing mistake or a real exception: "
                                      "check it at the source.", 1, last, 12 * last, st.soft), 18)
    for u in f["unusual"]:
        if not u["below"]:
            what = f"more than {fmt(u['high'])}"
        elif not u["above"]:
            what = f"less than {fmt(u['low'])}"
        else:
            what = f"outside {fmt(u['low'])} to {fmt(u['high'])}"
        row = _section(ws, st, row, _cap(f"{u['column']}: {fmt(u['count'])} values {what}"), 1, last)
        examples = u["examples"]
        if not examples:
            continue
        cols = [(str(c), "mark" if c == u["column"] else "auto") for c in columns]
        row = _table(ws, st, row, 1, cols, [[e.get(c) for c in columns] for e in examples])
        if u["count"] > len(examples):
            row = _para(ws, st, _gap(ws, row, 8), f"The {len(examples)} biggest of {fmt(u['count'])} are shown.",
                        1, last, 90, st.note)
        row = _gap(ws, row, 18)


def _quality(ws, st: _Styles, f: dict[str, Any]) -> None:
    _widths(ws, [30, 14, 14, 34])
    row = _head(ws, st, "Data quality", "The file as it was uploaded")
    empty_rows = max(f["rows_uploaded"] - f["double_rows"] - f["rows"], 0)
    row = _section(ws, st, row, "Rows", 1, 4)
    row = _table(ws, st, row, 1, [("What", "text"), ("Rows", "count")], [
        ["Rows in the upload", f["rows_uploaded"]], ["Rows that appeared twice", f["double_rows"]],
        ["Fully empty rows", empty_rows],
    ], total=["Rows used in this workbook", f["rows"]])
    row = _section(ws, st, _gap(ws, row, 18), "Empty cells", 1, 4)
    if not f["empty_by_column"]:
        row = _para(ws, st, row, "No cell is empty.", 1, 4, 80, st.soft)
    else:
        filled = any(e.get("filled_with") for e in f["empty_by_column"])
        cols: list[tuple] = [("Column", "text"), ("Empty cells", "count"), ("% of rows", "percent")]
        cols += [("Filled in the cleaned copy with", "muted")] if filled else []
        row = _table(ws, st, row, 1, cols,
                     [[e["column"], e["empty"], e["pct"]] + ([e.get("filled_with") or "Left empty"] if filled else [])
                      for e in f["empty_by_column"]])
        row = _para(ws, st, _gap(ws, row, 8), f"{fmt(f['empty_cells'])} of all cells are empty ({f['empty_pct']}%). "
                                              "The figures in this workbook leave them out instead of guessing a value.",
                    1, 4, 95, st.note)
    if f.get("quality_score") is not None:
        _para(ws, st, _gap(ws, row, 8), f"Quality score: {fmt(f['quality_score'], 0)} out of 100.", 1, 4, 95, st.soft)


def _columns(ws, st: _Styles, f: dict[str, Any], t: dict[str, Any], df: pl.DataFrame) -> None:
    about = t.get("column_descriptions") or {}
    _widths(ws, [22, 11, 11, 11, 15, 36] + ([46] if about else []))
    row = _head(ws, st, "Columns", f"The {fmt(len(df.columns))} columns of the file")
    rows = []
    for col in df.columns:
        series = df[col]
        seen = series.drop_nulls().unique(maintain_order=True).head(3).to_list()
        rows.append([col, f["column_kinds"].get(col, ""), len(series) - series.null_count(), series.null_count(),
                     series.n_unique() - (1 if series.null_count() else 0),
                     ", ".join(_show(v) for v in seen)[:120]] + ([about.get(col)] if about else []))
    cols: list[tuple] = [("Column", "text"), ("Kind", "muted"), ("Filled", "count"), ("Empty", "count"),
                         ("Different values", "count"), ("Examples", "wrap", 1, 34)]
    cols += [("What it holds", "wrap", 1, 44)] if about else []
    _table(ws, st, row, 1, cols, rows)


def _data(ws, st: _Styles, df: pl.DataFrame) -> None:
    shown = df.head(MAX_DATA_ROWS)
    # The same small space inside every cell as in the header above it
    day = st.get(num_format="yyyy-mm-dd", align="left", indent=1)
    stamp = st.get(num_format="yyyy-mm-dd hh:mm", align="left", indent=1)
    text = st.get(indent=1)
    whole = st.get(align="right", indent=1)
    decimal = st.get(align="right", indent=1, num_format="#,##0.00")
    floats = {c for c in shown.columns if shown[c].dtype in (pl.Float32, pl.Float64)}
    head = {True: st.get(bold=True, font_color=SOFT, bg_color=HEAD, bottom=1, bottom_color=LINE, valign="vcenter",
                         align="right", indent=1),
            False: st.get(bold=True, font_color=SOFT, bg_color=HEAD, bottom=1, bottom_color=LINE, valign="vcenter",
                          indent=1)}
    ws.set_row(0, HEAD_ROW)
    for i, col in enumerate(shown.columns):
        sample = [len(str(v)) for v in shown[col].head(200).to_list() if v is not None]
        ws.set_column(i, i, min(max([len(col) + 4] + [n + 2 for n in sample] + [10]), 40))
        ws.write(0, i, col, head[shown[col].dtype.is_numeric()])
    for r, values in enumerate(shown.iter_rows(), start=1):
        for i, value in enumerate(values):
            if value is None or (isinstance(value, float) and (math.isnan(value) or math.isinf(value))):
                continue
            if isinstance(value, datetime):
                ws.write_datetime(r, i, value.replace(tzinfo=None), stamp)
            elif isinstance(value, date):
                ws.write_datetime(r, i, datetime(value.year, value.month, value.day), day)
            elif isinstance(value, bool):
                ws.write_boolean(r, i, value, text)
            elif isinstance(value, (int, float)):
                ws.write_number(r, i, value, decimal if shown.columns[i] in floats else whole)
            else:
                ws.write_string(r, i, str(value)[:32000], text)
    ws.freeze_panes(1, 0)
    ws.repeat_rows(0)
    if shown.columns:
        ws.autofilter(0, 0, len(shown), len(shown.columns) - 1)
    if len(df) > MAX_DATA_ROWS:
        note = f"Only the first {fmt(MAX_DATA_ROWS)} of {fmt(len(df))} rows fit in Excel. All rows were used for the figures."
        ws.write(len(shown) + 2, 0, note, st.note)
