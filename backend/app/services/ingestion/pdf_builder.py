"""The PDF report about a dataset: what AI wrote, and the figures of the data itself.

Drawn with fpdf2, which is only Python: it works the same on Windows, on a Mac and in
the container, without system libraries.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import polars as pl
from fpdf import FPDF
from fpdf.enums import XPos, YPos

STATIC = Path(__file__).parents[2] / "static"

INK = (15, 23, 42)
MUTED = (100, 116, 139)
LINE = (226, 232, 240)
SHADE = (241, 245, 249)
GREEN = (4, 120, 87)

MARGIN = 18
CELL_GAP = 2
MAX_COLUMNS = 60
KINDS = {"numeric": "Number", "datetime": "Date", "boolean": "Yes or no", "categorical": "Text"}


def _number(value: Any) -> str:
    """1234.5 -> "1,234.5"; a missing value is a dash."""
    if value is None:
        return "–"
    try:
        value = float(value)
    except (TypeError, ValueError):
        return str(value)
    if value != value or value in (float("inf"), float("-inf")):
        return "–"
    if value and abs(value) < 1:
        return f"{value:.3g}"
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def _plain(text: Any) -> str:
    """AI sometimes writes Markdown. The PDF has no use for its signs."""
    text = re.sub(r"\*\*|__|`", "", str(text or ""))
    return re.sub(r"\s+", " ", text).strip()


class _Pdf(FPDF):
    def __init__(self, name: str):
        super().__init__(format="A4")
        self.report_name = name
        self.add_font("Inter", "", STATIC / "fonts" / "Inter-Regular.ttf")
        self.add_font("Inter", "B", STATIC / "fonts" / "Inter-SemiBold.ttf")
        self.set_margins(MARGIN, MARGIN)
        self.c_margin = 0  # texts start exactly where lines and boxes start
        self.set_auto_page_break(True, margin=22)

    def ink(self, size: float, color: tuple[int, int, int] = INK, *, bold: bool = False) -> None:
        self.set_font("Inter", "B" if bold else "", size)
        self.set_text_color(*color)

    def footer(self) -> None:
        self.set_y(-14)
        self.ink(8, MUTED)
        self.cell(self.epw - 30, 5, self.fit(self.report_name, self.epw - 30))
        self.cell(30, 5, f"Page {self.page_no()} of {{nb}}", align="R")

    def fit(self, text: str, width: float) -> str:
        """Shortens a text that is wider than its place."""
        if self.get_string_width(text) <= width:
            return text
        while text and self.get_string_width(text + "…") > width:
            text = text[:-1]
        return text.rstrip() + "…"

    def paragraph(self, text: str, *, size: float = 10, color: tuple[int, int, int] = INK) -> None:
        self.ink(size, color)
        self.multi_cell(0, size * 0.55, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def heading(self, text: str, room: float = 30) -> None:
        """A heading never stands alone at the end of a page."""
        if self.will_page_break(room):
            self.add_page()
        else:
            self.ln(8)
        self.ink(13, bold=True)
        self.cell(0, 7, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(2)


class AdvancedPdfBuilder:
    def __init__(
        self,
        df: pl.DataFrame,
        profile: dict[str, Any],
        dataset_name: str,
        ai_content: dict[str, Any],
    ):
        self.df = df
        self.profile = profile or {}
        # The report is about the file as it was uploaded, not about its cleaned copy
        self.original = self.profile.get("original_stats") or self.profile
        self.name = dataset_name or "Dataset"
        self.ai = ai_content or {}
        self.pdf = _Pdf(self.name)

    def build(self) -> bytes:
        """Draws the report and returns the file."""
        self.pdf.set_title(self.name)
        self.pdf.set_creator("Data Insight")
        self.pdf.add_page()
        self._title()
        self._totals()
        self._written_by_ai()
        self._sample_note()
        self._common_values()
        self._numbers()
        self._columns()
        return bytes(self.pdf.output())

    @property
    def _columns_profile(self) -> dict[str, dict[str, Any]]:
        return self.original.get("columns") or {}

    def _title(self) -> None:
        pdf = self.pdf
        pdf.image(str(STATIC / "logo_full.png"), x=MARGIN, h=14)
        pdf.ln(9)
        pdf.ink(20, bold=True)
        pdf.multi_cell(0, 9, self.name, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        now = datetime.now(timezone.utc)
        pdf.paragraph(f"Report about this dataset, made on {now.day} {now:%B %Y}", color=MUTED)
        pdf.ln(6)

    def _totals(self) -> None:
        """The four figures in one row, with lines between them."""
        pdf = self.pdf
        empty = self.original.get("sparsity_pct")
        items = [
            ("Rows", _number(self.original.get("row_count", len(self.df)))),
            ("Columns", _number(self.original.get("column_count", len(self.df.columns)))),
            ("Empty cells", "–" if empty is None else f"{_number(empty)}%"),
            ("Rows that repeat", _number(self.original.get("duplicate_rows"))),
        ]
        width, height, top = pdf.epw / len(items), 20, pdf.get_y()
        pdf.set_draw_color(*LINE)
        for index, (label, value) in enumerate(items):
            left = MARGIN + index * width
            pdf.rect(left, top, width, height)
            pdf.set_xy(left + 3, top + 3)
            pdf.ink(8.5, MUTED)
            pdf.cell(width - 6, 5, label)
            pdf.set_xy(left + 3, top + 9)
            pdf.ink(15, bold=True)
            pdf.cell(width - 6, 7, value)
        pdf.set_xy(MARGIN, top + height)

    def _list(self, title: str, items: Iterable[Any]) -> None:
        texts = [text for text in map(_plain, items) if text]
        if not texts:
            return
        pdf = self.pdf
        pdf.heading(title)
        for text in texts:
            if pdf.will_page_break(8):
                pdf.add_page()
            pdf.set_fill_color(*GREEN)
            pdf.rect(MARGIN, pdf.get_y() + 2, 1.4, 1.4, style="F")
            pdf.set_x(MARGIN + 5)
            pdf.ink(10)
            pdf.multi_cell(pdf.epw - 5, 5.5, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            pdf.ln(1.5)

    def _written_by_ai(self) -> None:
        summary = _plain(self.ai.get("executive_summary"))
        findings = self.ai.get("insights") or []
        if not summary and not findings:
            self.pdf.heading("Summary")
            self.pdf.paragraph(
                "AI could not write a summary this time. The figures below come from the data itself.",
            )
            return
        if summary:
            self.pdf.heading("Summary")
            self.pdf.paragraph(summary)
        self._list("What stands out", findings)
        self._list("Unusual values", [self.ai.get("anomaly_summary")])
        self._list("What you can do", self.ai.get("recommendations") or [])
        self.pdf.ln(2)
        self.pdf.paragraph(
            "These texts are written by AI. Check important facts in the data.", size=8.5, color=MUTED,
        )

    def _sample_note(self) -> None:
        """Counts of a sample must not be read as counts of the whole file."""
        rows = self.original.get("sampled_rows")
        if rows:
            self.pdf.ln(5)
            self.pdf.paragraph(
                f"This is a large file. The figures below come from {rows:,} of its rows, picked at random.",
                size=9, color=MUTED,
            )

    def _common_values(self) -> None:
        """Bars for text columns in which values repeat. Names and ids say nothing here."""
        rows = self.original.get("sampled_rows") or len(self.df)
        worth = [
            (name, column["top_values"][:6])
            for name, column in self._columns_profile.items()
            if column.get("type") == "categorical"
            and len(column.get("top_values") or []) > 1
            and column["top_values"][0].get("count", 0) >= max(3, rows / 100)
        ][:4]
        pdf = self.pdf
        for index, (name, values) in enumerate(worth):
            room = 24 + len(values) * 8
            if index == 0:
                pdf.heading("Most common values", room)
            elif pdf.will_page_break(room - 12):
                pdf.add_page()
            else:
                pdf.ln(4)
            pdf.ink(10, bold=True)
            pdf.cell(0, 6, pdf.fit(name, pdf.epw), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            largest = values[0]["count"]
            label, amount = 55, 22
            track = pdf.epw - label - amount
            for value in values:
                y = pdf.get_y()
                pdf.ink(9)
                text = "Empty" if value.get("value") is None else str(value["value"])
                pdf.cell(label, 7, pdf.fit(text, label - 4))
                pdf.set_fill_color(*SHADE)
                pdf.rect(MARGIN + label, y + 2, track, 3, style="F")
                pdf.set_fill_color(*GREEN)
                pdf.rect(MARGIN + label, y + 2, track * value["count"] / largest, 3, style="F")
                pdf.set_xy(MARGIN + label + track, y)
                pdf.cell(amount, 7, _number(value["count"]), align="R", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def _table(self, title: str, heads: list[str], widths: list[float], rows: list[list[str]], numbers: set[int]) -> None:
        """A table that repeats its head on every page."""
        pdf = self.pdf
        if not rows:
            return
        pdf.heading(title, 40)
        sizes = [pdf.epw * width / sum(widths) for width in widths]

        def head() -> None:
            pdf.set_fill_color(*SHADE)
            pdf.ink(8.5, MUTED)
            left, top = MARGIN, pdf.get_y()
            pdf.rect(left, top, pdf.epw, 8, style="F")
            for index, text in enumerate(heads):
                pdf.set_xy(left + CELL_GAP, top)
                pdf.cell(sizes[index] - 2 * CELL_GAP, 8, text, align="R" if index in numbers else "L")
                left += sizes[index]
            pdf.set_xy(MARGIN, top + 8)

        head()
        pdf.set_draw_color(*LINE)
        for row in rows:
            pdf.ink(9)
            lines = [
                pdf.multi_cell(sizes[i] - 2 * CELL_GAP, 4.6, text, dry_run=True, output="LINES", align="L") or [""]
                for i, text in enumerate(row)
            ]
            height = max(len(cell) for cell in lines) * 4.6 + 3.4
            if pdf.will_page_break(height):
                pdf.add_page()
                head()
                pdf.ink(9)
            top, left = pdf.get_y(), MARGIN
            for index, text in enumerate(row):
                pdf.set_xy(left + CELL_GAP, top + 1.7)
                pdf.multi_cell(sizes[index] - 2 * CELL_GAP, 4.6, text, align="R" if index in numbers else "L")
                left += sizes[index]
            pdf.set_xy(MARGIN, top + height)
            pdf.line(MARGIN, top + height, MARGIN + pdf.epw, top + height)

    def _numbers(self) -> None:
        rows = [
            [name, *(_number(column.get(key)) for key in ("min", "mean", "median", "max"))]
            for name, column in self._columns_profile.items()
            if column.get("type") == "numeric"
        ][:MAX_COLUMNS]
        self._table(
            "Columns with numbers", ["Column", "Lowest", "Average", "Middle", "Highest"], [3, 2, 2, 2, 2], rows, {1, 2, 3, 4},
        )

    def _columns(self) -> None:
        meanings = self.ai.get("column_descriptions") or {}
        columns = list(self._columns_profile.items())
        rows = [
            [
                name,
                KINDS.get(column.get("type", ""), str(column.get("dtype") or "–")),
                _number(column.get("unique_count")),
                "–" if column.get("null_pct") is None else f"{_number(column['null_pct'])}%",
                *([_plain(meanings.get(name))] if meanings else []),
            ]
            for name, column in columns[:MAX_COLUMNS]
        ]
        heads = ["Column", "Kind", "Different values", "Empty"]
        # Without words from AI the last column would be blank
        self._table(
            "All columns", [*heads, "What it seems to hold"] if meanings else heads,
            [3, 1.7, 2, 1.3, 5] if meanings else [4, 2, 2, 2], rows, {2, 3},
        )
        if len(columns) > MAX_COLUMNS:
            self.pdf.ln(3)
            self.pdf.paragraph(f"The first {MAX_COLUMNS} of {len(columns)} columns.", size=8.5, color=MUTED)
