"""The Excel and PDF files of a dataset: starting the job, and the PDF itself."""
import io
from datetime import datetime, timedelta, timezone

import openpyxl
import polars as pl
import pytest
import pytest_asyncio
from kombu.exceptions import OperationalError

from app.core import storage
from app.models.dataset import DatasetStatus
from app.models.tenant import PlanType
from app.services.ingestion.cleaner import DatasetCleaner
from app.services.insight.facts import allowed_numbers, find_facts
from app.services.insight.texts import checked, from_code
from app.services.insight.workbook import build_workbook
from app.services.ingestion.pdf_builder import AdvancedPdfBuilder
from app.services.ingestion.profiler import DataProfiler
from tests.integration.test_feature_fixes import (  # noqa: F401  (fixtures)
    in_workspace,
    no_celery,
    sales,
)
from tests.integration.test_security_fixes import (  # noqa: F401  (fixtures)
    API,
    isolated,
    world,
    write_upload,
)


@pytest_asyncio.fixture(autouse=True)
async def plan_with_ai_excel(test_db, world):
    world.acme.plan = PlanType.enterprise
    await test_db.commit()


@pytest.mark.asyncio
async def test_second_click_does_not_start_a_second_job(client, in_workspace, sales, no_celery):
    url, headers = f"{API}/tenant-datasets/{sales.id}/ai-excel", in_workspace("org_admin")
    first = await client.post(url, headers=headers)
    assert first.status_code == 200, first.text
    assert (await client.post(url, headers=headers)).status_code == 409
    assert len(no_celery) == 1


@pytest.mark.asyncio
async def test_a_lost_job_can_be_started_again(client, test_db, in_workspace, sales, no_celery):
    sales.status = DatasetStatus.profiling
    sales.updated_at = datetime.now(timezone.utc) - timedelta(minutes=21)
    await test_db.commit()
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/ai-excel", headers=in_workspace("org_admin"),
    )
    assert res.status_code == 200, res.text
    assert len(no_celery) == 1


@pytest.mark.asyncio
async def test_no_queue_leaves_the_dataset_as_it_was(
    client, test_db, in_workspace, sales, monkeypatch,
):
    from app.worker.tasks import excel_tasks

    def fail(*_args):
        raise OperationalError("no redis")

    monkeypatch.setattr(excel_tasks.generate_ai_excel_task, "delay", fail)
    sales.excel_url = "old.xlsx"
    await test_db.commit()
    before = sales.status
    res = await client.post(
        f"{API}/tenant-datasets/{sales.id}/ai-excel", headers=in_workspace("org_admin"),
    )
    assert res.status_code == 503
    await test_db.refresh(sales)
    assert (sales.status, sales.excel_url) == (before, "old.xlsx")


def profile_of(columns: dict) -> dict:
    return {"row_count": 3, "column_count": len(columns), "sparsity_pct": 0, "duplicate_rows": 0, "columns": columns}


@pytest.mark.parametrize("ai", [{}, {"executive_summary": "**Good** ₹ → 😀", "insights": ["One"], "recommendations": [None]}])
def test_pdf_with_and_without_ai_text(ai):
    df = pl.DataFrame({"city": ["Surat", "Surat", None], "cost": [1.5, 2.0, 3.0]})
    profile = profile_of({
        "city": {"type": "categorical", "unique_count": 1, "null_pct": 33.3, "top_values": [{"value": "Surat", "count": 2}]},
        "cost": {"type": "numeric", "unique_count": 3, "null_pct": 0, "min": 1.5, "mean": 2.17, "median": 2, "max": 3},
    })
    assert AdvancedPdfBuilder(df, profile, "Sales ₹ report", ai).build().startswith(b"%PDF")


def test_pdf_of_an_empty_file():
    assert AdvancedPdfBuilder(pl.DataFrame(), {}, "", {}).build().startswith(b"%PDF")


def make_workbook(df, kind="dataset"):
    facts = find_facts(df, "Sales")
    return facts, openpyxl.load_workbook(io.BytesIO(build_workbook(df, facts, from_code(facts), kind)))


def test_workbook_uses_every_row_as_uploaded():
    df = pl.DataFrame({
        "date": ["2024-01-05", "2024-02-05", "2024-02-05", "2024-03-09", None],
        "region": ["North", "South", "South", "North", None],
        "amount": [10.0, 5.0, 5.0, None, None],
    })
    facts, book = make_workbook(df)
    assert book.sheetnames == [
        "Summary", "Breakdown", "Over time", "Numbers", "Unusual values", "Data quality", "Columns", "Data",
    ]
    # One double row counted once, the empty row left out, the empty amount not guessed
    assert (facts["rows_uploaded"], facts["double_rows"], facts["rows"]) == (5, 1, 3)
    assert facts["main"] == "amount" and facts["measures"][0]["total"] == 15.0
    assert facts["date"] == "date"  # dates written as text are found
    data = list(book["Data"].iter_rows(values_only=True))
    assert len(data) == 4 and data[3][2] is None
    north = next(i for i in facts["breakdowns"][0]["items"] if i["value"] == "North")
    assert (north["total"], north["total_pct"]) == (10.0, 66.7)


def test_each_report_kind_has_its_own_sheets():
    df = pl.DataFrame({"city": ["Surat", "Pune", "Surat"], "cost": [1.5, 2.0, 3.0]})
    assert make_workbook(df, "forecast")[1].sheetnames == ["Summary", "Over time", "Numbers"]
    assert make_workbook(df, "dashboard")[1].sheetnames == ["Summary", "Breakdown", "Over time"]
    facts, book = make_workbook(df, "executive")
    # Without a date there is no forecast, and the sheet says why instead of inventing one
    assert "reason" in facts["forecast"]
    texts = [str(c) for row in book["Over time"].iter_rows(values_only=True) for c in row if c]
    assert any("no date column" in t for t in texts), texts


def test_ai_words_with_a_number_not_in_the_facts_are_left_out():
    facts = find_facts(pl.DataFrame({"region": ["A", "B", "A"], "sales": [1.0, 2.0, 3.0]}), "Sales")
    known = allowed_numbers(facts)
    assert checked(["Sales total 6.", "Sales will grow 40% next year."], known) == ["Sales total 6."]


@pytest.mark.asyncio
async def test_only_files_that_exist_are_listed(client, test_db, in_workspace, sales):
    sales.excel_url, sales.pdf_url = "made.xlsx", "lost.pdf"
    await test_db.commit()
    write_upload(storage.DATASETS_BUCKET, "made.xlsx", b"12345")
    res = await client.get(f"{API}/tenant-datasets/{sales.id}/files", headers=in_workspace("org_admin"))
    assert res.status_code == 200, res.text
    files = res.json()["data"]
    assert [(f["id"], f["size_bytes"]) for f in files] == [("excel", 5)]
    assert datetime.fromisoformat(files[0]["made_at"]).tzinfo


@pytest.mark.asyncio
async def test_link_downloads_the_file_without_sign_in(client, test_db, in_workspace, sales):
    sales.name, sales.excel_url, sales.pdf_url = "Sales ₹ 1", "made.xlsx", "made.pdf"
    await test_db.commit()
    write_upload(storage.DATASETS_BUCKET, "made.xlsx", b"12345")
    write_upload(storage.DATASETS_BUCKET, "made.pdf", b"%PDF")
    base, headers = f"{API}/tenant-datasets/{sales.id}/files", in_workspace("org_admin")

    async def follow(path):
        res = await client.get(f"{base}/{path}", headers=headers)
        assert res.status_code == 200, res.text
        return await client.get(res.json()["url"])

    excel = await follow("excel/link")
    assert excel.content == b"12345"
    assert excel.headers["content-disposition"].startswith("attachment")
    assert "Sales" in excel.headers["content-disposition"]
    assert (await follow("pdf/link?view=true")).headers["content-disposition"].startswith("inline")
    # Only a PDF ever opens in the browser
    assert (await follow("excel/link?view=true")).headers["content-disposition"].startswith("attachment")

    assert (await client.get(f"{base}/excel/link")).status_code == 401
    sales.excel_url = "lost.xlsx"
    await test_db.commit()
    assert (await client.get(f"{base}/excel/link", headers=headers)).status_code == 404


def test_cleaning_keeps_the_rows_in_order():
    df = pl.DataFrame({"id": [*range(500), 3, 7]})
    cleaned, metrics = DatasetCleaner.clean_dataframe(df)
    assert cleaned["id"].to_list() == list(range(500))
    assert metrics["duplicates_removed"] == 2
