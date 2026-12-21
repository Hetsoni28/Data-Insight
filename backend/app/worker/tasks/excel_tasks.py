"""AI-Powered 15-Tab Excel Generation Celery Task.

Generates a professionally formatted 15-tab .xlsx file from a dataset using
AdvancedExcelBuilder + XlsxWriter. Every tab is driven by real dataset data.
Zero fake data policy enforced.
"""

from __future__ import annotations

import asyncio
import io
import json
import re
import uuid
from typing import Any

from celery import shared_task
from celery.exceptions import Retry
from loguru import logger


@shared_task(
    bind=True,
    name="dataset.generate_excel",
    max_retries=2,
    default_retry_delay=60,
)
def generate_ai_excel_task(self, dataset_id: str, user_id: str):
    """Celery task: generate real AI Excel file from dataset."""
    # Must create fresh loop each time
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(_generate_ai_excel_safe(self, dataset_id, user_id))
    except Exception as exc:
        raise self.retry(exc=exc)
    finally:
        try:
            loop.run_until_complete(loop.shutdown_asyncgens())
        except Exception:
            pass
        loop.close()


@shared_task(
    bind=True,
    name="dataset.generate_clean_export",
    max_retries=2,
    default_retry_delay=30,
)
def generate_clean_export_task(self, dataset_id: str, user_id: str):
    """Celery task: clean full dataset and export ALL clean rows.

    Logic:
      - Cleans full dataset (removes duplicates, empty rows, fills nulls)
      - If clean rows ≤ 1,048,575 → 3-tab Excel with ALL rows + quality dashboard
      - If clean rows > 1,048,575 → ZIP (Quality_Report.xlsx + Clean_Data.csv with ALL rows)
    Result is stored and user is notified via WebSocket.
    """
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(_generate_clean_export_safe(self, dataset_id, user_id))
    except Exception as exc:
        raise self.retry(exc=exc)
    finally:
        try:
            loop.run_until_complete(loop.shutdown_asyncgens())
        except Exception:
            pass
        loop.close()


async def _generate_clean_export_safe(task, dataset_id: str, user_id: str):
    import zipfile

    import httpx

    from app.core.storage import (
        DATASETS_BUCKET,
        LOCAL_UPLOADS_DIR,
        clean_export_storage_path,
        get_signed_url,
        is_local_storage,
    )
    from app.core.websockets import manager as ws_manager
    from app.db.session import AsyncSessionLocal
    from app.models.dataset import DatasetStatus
    from app.repositories.dataset import DatasetRepository
    from app.services.ingestion.clean_excel_builder import CleanExcelBuilder
    from app.services.ingestion.cleaner import DatasetCleaner
    from app.services.ingestion.polars_engine import PolarsEngine
    from app.services.ingestion.profiler import DataProfiler

    EXCEL_MAX   = 1_048_575
    PROFILE_CAP = 500_000

    try:
        async with AsyncSessionLocal() as session:
            ds_repo  = DatasetRepository(session)
            dataset  = await ds_repo.get_by_id(uuid.UUID(dataset_id))
            if not dataset:
                logger.error(f"[CleanExport] Dataset {dataset_id} not found")
                return

            try:
                # ── 1. Mark as processing ─────────────────────────────────────
                dataset.status = DatasetStatus.profiling
                await session.commit()

                # ── 2. Download file bytes ────────────────────────────────────
                if is_local_storage():
                    local_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / dataset.file_url
                    file_bytes = local_path.read_bytes()
                else:
                    signed_url = await get_signed_url(DATASETS_BUCKET, dataset.file_url, expires_in=600)
                    async with httpx.AsyncClient(timeout=300) as client:
                        response = await client.get(signed_url)
                        file_bytes = response.content

                # ── 3. Parse ──────────────────────────────────────────────────
                from pathlib import Path as _Path
                ext = _Path(dataset.file_url).suffix.lower().lstrip(".")
                if not ext and dataset.original_filename:
                    ext = _Path(dataset.original_filename).suffix.lower().lstrip(".")
                if not ext:
                    ext = str(dataset.file_type)
                ext = ext.lower().strip().lstrip(".")

                try:
                    df_original = PolarsEngine.load_from_bytes(file_bytes=file_bytes, file_type=ext)
                except Exception as parse_err:
                    logger.warning(f"[CleanExport] Parse as {ext} failed ({parse_err}), trying CSV")
                    df_original = PolarsEngine.read_csv_from_bytes(file_bytes)

                total_rows = len(df_original)
                logger.info(f"[CleanExport] Loaded {total_rows:,} rows × {len(df_original.columns)} cols")

                # ── 4. Clean FULL dataset — exact counts always ───────────────
                df_cleaned, cleaning_metrics = DatasetCleaner.clean_dataframe(df_original)
                clean_rows = len(df_cleaned)
                logger.info(
                    f"[CleanExport] Cleaned: {cleaning_metrics['duplicates_removed']:,} dupes, "
                    f"{cleaning_metrics['nulls_filled']:,} nulls filled → {clean_rows:,} clean rows"
                )

                # ── 5. Profile sample for column stats (fast) ─────────────────
                orig_sample  = df_original.sample(n=min(PROFILE_CAP, total_rows), seed=42) if total_rows > PROFILE_CAP else df_original
                clean_sample = df_cleaned.sample(n=min(PROFILE_CAP, clean_rows), seed=42) if clean_rows > PROFILE_CAP else df_cleaned
                original_profile = DataProfiler.profile_dataframe(orig_sample)
                clean_profile    = DataProfiler.profile_dataframe(clean_sample)
                # Inject exact counts from full-dataset cleaning
                original_profile["row_count"]    = total_rows
                original_profile["column_count"] = len(df_original.columns)
                clean_profile["row_count"]       = clean_rows
                clean_profile["column_count"]    = len(df_cleaned.columns)

                # ── 6. Build output file ──────────────────────────────────────
                safe_base = "".join(c if c.isalnum() or c in "-_." else "_" for c in f"Clean_{dataset.name}")

                if clean_rows <= EXCEL_MAX:
                    # ✅ All rows fit in Excel → 3-tab Excel with ALL rows
                    logger.info(f"[CleanExport] Building Excel with ALL {clean_rows:,} clean rows")
                    file_bytes_out = CleanExcelBuilder(
                        df_original=df_original,
                        df_cleaned=df_cleaned,          # ALL rows, no cap
                        cleaning_metrics=cleaning_metrics,
                        original_profile=original_profile,
                        clean_profile=clean_profile,
                        dataset_name=dataset.name,
                    ).build()
                    out_filename = safe_base + ".xlsx"
                    content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                else:
                    # 📦 Too many rows for Excel → ZIP: quality Excel + full CSV
                    logger.info(f"[CleanExport] {clean_rows:,} rows > Excel limit → building ZIP")

                    # Quality dashboard Excel (dashboard + profiles only, no data rows)
                    quality_excel = CleanExcelBuilder(
                        df_original=df_original.head(1),
                        df_cleaned=df_cleaned.head(0),   # empty data sheet
                        cleaning_metrics=cleaning_metrics,
                        original_profile=original_profile,
                        clean_profile=clean_profile,
                        dataset_name=dataset.name,
                    ).build()

                    # Full CSV — ALL clean rows (Polars Rust speed, no row limit)
                    csv_bytes = df_cleaned.write_csv().encode("utf-8-sig")

                    # Zip them together
                    zip_buf = io.BytesIO()
                    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
                        zf.writestr("Quality_Report.xlsx", quality_excel)
                        zf.writestr(f"Clean_Data_{clean_rows}_rows.csv", csv_bytes)
                    zip_buf.seek(0)
                    file_bytes_out = zip_buf.read()
                    out_filename   = safe_base + ".zip"
                    content_type   = "application/zip"

                # ── 7. Upload to storage ──────────────────────────────────────
                # Scoped by tenant + dataset: names are not unique across organizations.
                storage_path = clean_export_storage_path(
                    dataset.tenant_id, dataset.id, out_filename,
                )
                if is_local_storage():
                    out_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / storage_path
                    out_path.parent.mkdir(parents=True, exist_ok=True)
                    out_path.write_bytes(file_bytes_out)
                    stored_url = storage_path
                else:
                    from app.core.storage import _client
                    client = _client()
                    client.storage.from_(DATASETS_BUCKET).upload(
                        path=storage_path,
                        file=file_bytes_out,
                        file_options={"content-type": content_type, "upsert": "true"},
                    )
                    stored_url = storage_path

                # ── 8. Store URL on dataset and mark ready ────────────────────
                # Re-use the excel_url field with a special prefix so frontend
                # knows this is a clean export, not an AI Excel
                dataset.excel_url = f"clean_export::{stored_url}"
                dataset.status    = DatasetStatus.ready
                await session.commit()
                logger.info(f"[CleanExport] Done → {out_filename} ({len(file_bytes_out):,} bytes)")

                # ── 9. Notify via WebSocket ───────────────────────────────────
                try:
                    await ws_manager.publish_tenant_event(
                        str(dataset.tenant_id),
                        "dataset_clean_export_ready",
                        {"dataset_id": str(dataset.id), "filename": out_filename, "clean_rows": clean_rows},
                    )
                except Exception:
                    pass

            except Exception as exc:
                logger.exception(f"[CleanExport] Failed: {exc}")
                try:
                    dataset.status = DatasetStatus.error
                    dataset.error_message = str(exc)[:500]
                    await session.commit()
                except Exception:
                    pass
                raise task.retry(exc=exc)

    except Exception as exc:
        logger.exception(f"[CleanExport] Unhandled error: {exc}")


async def _get_ai_content(
    df,
    profile: dict[str, Any],
    dataset_name: str,
    session=None,
    dataset=None,
    user_id: str | None = None,
) -> dict[str, Any]:
    """Call the AI to generate real insights from dataset statistics. Returns structured dict.

    With a session and dataset, the tokens used are recorded for the organization.
    """
    empty = {
        "executive_summary": "",
        "insights": [],
        "recommendations": [],
        "anomaly_summary": "",
        "column_descriptions": {},
    }
    try:
        import polars as pl

        from app.core.config import settings
        from app.services.ai.router import LLMRouter

        # AI describes the file as it was uploaded: `df` is the cleaned copy, in which
        # empty cells are filled and repeated rows are gone
        uploaded = profile.get("original_stats") or profile
        uploaded_columns = uploaded.get("columns") or {}
        row_count = uploaded.get("row_count") or len(df)
        col_count = len(df.columns)
        quality = uploaded.get("quality_score") or 0
        missing_pct = uploaded.get("sparsity_pct") or 0
        dup_rows = uploaded.get("duplicate_rows") or 0

        # Build per-column stats summary (real data, no fake values)
        col_summary_lines = []
        for col in df.columns[:40]:  # limit for prompt size
            dtype = str(df[col].dtype)
            np_ = (uploaded_columns.get(col) or {}).get("null_pct") or 0
            uc = int(df[col].n_unique())
            extras = ""
            num_types = (
                pl.Float32,
                pl.Float64,
                pl.Int8,
                pl.Int16,
                pl.Int32,
                pl.Int64,
                pl.UInt8,
                pl.UInt16,
                pl.UInt32,
                pl.UInt64,
            )
            if df[col].dtype in num_types:
                s = df[col].drop_nulls()
                if len(s):
                    extras = f" mean={round(float(s.mean()), 2)} min={round(float(s.min()), 2)} max={round(float(s.max()), 2)}"
            elif df[col].dtype == pl.Utf8 and uc <= 20:
                top = (
                    df[col]
                    .drop_nulls()
                    .value_counts()
                    .sort("count", descending=True)
                    .head(3)
                )
                vals = [str(r[0]) for r in top.iter_rows()]
                extras = f" top_values=[{', '.join(vals)}]"
            col_summary_lines.append(
                f"  - {col} ({dtype}): null={np_}% unique={uc}{extras}",
            )

        col_summary = "\n".join(col_summary_lines)

        prompt = f"""You are a senior data analyst. Analyze this dataset and return ONLY valid JSON.

Dataset: {dataset_name}
Rows: {row_count:,}  |  Columns: {col_count}  |  Quality Score: {quality:.1f}/100
Missing Data: {missing_pct:.1f}%  |  Duplicate Rows: {dup_rows}

Column Statistics:
{col_summary}

Return ONLY this exact JSON structure (no markdown, no explanation):
{{
  "executive_summary": "2-3 sentence business overview of this dataset",
  "insights": [
    "First key business insight from the data",
    "Second key business insight",
    "Third key business insight"
  ],
  "recommendations": [
    "First actionable recommendation",
    "Second actionable recommendation",
    "Third actionable recommendation"
  ],
  "anomaly_summary": "Brief description of any data quality issues or outliers detected",
  "column_descriptions": {{
    "{df.columns[0] if df.columns else 'col'}": "Plain English description of what this column represents"
  }}
}}

Write column_descriptions for every column listed above. Use only the numbers given here
and never estimate or invent one. Use simple words. Return ONLY valid JSON."""

        router = LLMRouter(
            groq_api_key=settings.GROQ_API_KEY,
            gemini_api_key=settings.GEMINI_API_KEY,
        )
        response = await router.generate(
            prompt=prompt,
            task_type="deep_report",
            temperature=0.2,
            max_tokens=8000,  # what a model thinks counts too, and a cut-off answer is lost
            json_mode=True,
        )
        if session and dataset:
            from app.services.ai_usage import record_ai_usage

            await record_ai_usage(
                session,
                response,
                tenant_id=dataset.tenant_id,
                user_id=uuid.UUID(user_id) if user_id else None,
                feature="excel_generation",
                dataset_id=dataset.id,
            )
        text = response.content.strip()

        # Strip markdown fences if present
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.MULTILINE)
        text = re.sub(r"\s*```$", "", text, flags=re.MULTILINE)

        # Extract first JSON object
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            logger.warning(
                "[AI Excel] No JSON found in AI response — using empty content",
            )
            return empty

        data = json.loads(match.group())

        # Validate structure
        return {
            "executive_summary": str(data.get("executive_summary", "")),
            "insights": [str(x) for x in data.get("insights", []) if x][:5],
            "recommendations": [str(x) for x in data.get("recommendations", []) if x][
                :5
            ],
            "anomaly_summary": str(data.get("anomaly_summary", "")),
            "column_descriptions": {
                k: str(v) for k, v in data.get("column_descriptions", {}).items()
            },
        }

    except Exception as exc:
        logger.warning(f"[AI Excel] AI content generation failed (non-critical): {exc}")
        return empty


async def _generate_ai_excel_safe(task, dataset_id: str, user_id: str):
    import httpx

    from app.core.storage import (
        DATASETS_BUCKET,
        LOCAL_UPLOADS_DIR,
        get_signed_url,
        is_local_storage,
    )
    from app.core.websockets import manager as ws_manager
    from app.db.session import AsyncSessionLocal
    from app.models.dataset import DatasetStatus
    from app.repositories.dataset import DatasetRepository
    from app.services.ingestion.cleaner import DatasetCleaner
    from app.services.ingestion.polars_engine import PolarsEngine
    from app.services.ingestion.profiler import DataProfiler

    try:
        async with AsyncSessionLocal() as session:
            ds_repo = DatasetRepository(session)
            dataset = await ds_repo.get_by_id(uuid.UUID(dataset_id))
            if not dataset:
                logger.error(f"Dataset {dataset_id} not found")
                return
            if task.request.retries and dataset.status == DatasetStatus.ready and dataset.excel_url:
                logger.info(f"The files of {dataset_id} were made by another job")
                return

            try:
                # 1. Download File
                if is_local_storage():
                    local_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / dataset.file_url
                    file_bytes = local_path.read_bytes()
                else:
                    signed_url = await get_signed_url(
                        DATASETS_BUCKET,
                        dataset.file_url,
                        expires_in=300,
                    )
                    async with httpx.AsyncClient(timeout=120) as client:
                        response = await client.get(signed_url)
                        response.raise_for_status()
                        file_bytes = response.content

                # Use file_url extension first (handles cases where a cleaned file is saved as .csv
                # but original_filename is still .xlsx)
                from pathlib import Path as _Path
                ext = _Path(dataset.file_url).suffix.lower().lstrip(".")
                
                if not ext and dataset.original_filename:
                    ext = _Path(dataset.original_filename).suffix.lower().lstrip(".")
                    
                if not ext:
                    ext = str(dataset.file_type)
                ext = ext.lower().strip().lstrip(".")

                try:
                    df_original = PolarsEngine.load_from_bytes(file_bytes=file_bytes, file_type=ext)
                except Exception as parse_err:
                    logger.warning(f"Failed to parse as {ext} ({parse_err}), trying CSV fallback")
                    df_original = PolarsEngine.read_csv_from_bytes(file_bytes)

                total_rows = len(df_original)
                logger.info(f"Dataset loaded: {total_rows:,} rows × {len(df_original.columns)} cols")

                # Figures come from every row. Only a file beyond this is measured on a
                # random sample, and then the report says so.
                PROFILE_SAMPLE = 5_000_000

                # 3. Clean the FULL dataset — always exact counts regardless of size
                logger.info("Cleaning full dataset...")
                df_cleaned, cleaning_metrics = DatasetCleaner.clean_dataframe(df_original)
                logger.info(
                    f"Cleaned: {cleaning_metrics['duplicates_removed']:,} dupes, "
                    f"{cleaning_metrics['nulls_filled']:,} nulls filled, "
                    f"{len(df_cleaned):,} rows remain"
                )

                # 4. Profile — use sample for large datasets to keep it fast
                if total_rows > PROFILE_SAMPLE:
                    logger.info(f"Large dataset — sampling {PROFILE_SAMPLE:,} rows for profiling")
                    df_sample = df_cleaned.sample(n=min(PROFILE_SAMPLE, len(df_cleaned)), seed=42)
                    original_sample = df_original.sample(n=min(PROFILE_SAMPLE, len(df_original)), seed=42)
                else:
                    df_sample = df_cleaned
                    original_sample = df_original

                original_profile = DataProfiler.profile_dataframe(original_sample)
                profile = DataProfiler.profile_dataframe(df_sample)

                # Inject EXACT counts from the full-dataset cleaning (overrides sampled stats)
                if total_rows > PROFILE_SAMPLE:
                    original_profile["sampled_rows"] = len(original_sample)
                    original_profile["duplicate_rows"] = cleaning_metrics["duplicates_removed"]
                original_profile["row_count"] = total_rows
                original_profile["column_count"] = len(df_original.columns)
                profile["row_count"] = len(df_cleaned)
                profile["column_count"] = len(df_cleaned.columns)
                profile["original_stats"] = original_profile
                profile["cleaning_metrics"] = cleaning_metrics

                # 7. Get AI Insights, then build Excel with smart row count
                ai_content = await _get_ai_content(
                    df_cleaned, profile, dataset.name, session, dataset, user_id,
                )
                from app.services.ingestion.excel_builder import AdvancedExcelBuilder

                excel_bytes = AdvancedExcelBuilder(
                    df=df_cleaned,
                    profile=profile,
                    dataset_name=dataset.name,
                    ai_content=ai_content,
                    dataset_id=dataset_id,
                    workspace_id=str(dataset.workspace_id) if dataset.workspace_id else None,
                    original_profile=original_profile,
                    cleaning_metrics=cleaning_metrics,
                ).build()

                # The Excel file is still worth having when the PDF cannot be made
                try:
                    from app.services.ingestion.pdf_builder import AdvancedPdfBuilder

                    pdf_bytes = AdvancedPdfBuilder(
                        df=df_cleaned,
                        profile=profile,
                        dataset_name=dataset.name,
                        ai_content=ai_content,
                    ).build()
                except Exception as e:
                    logger.error(f"PDF generation failed: {e}")
                    pdf_bytes = None

                # 6. Upload
                new_filename = f"ai_excel_{dataset_id}.xlsx"
                pdf_filename = f"ai_report_{dataset_id}.pdf"

                if is_local_storage():
                    out_path = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / new_filename
                    out_path.parent.mkdir(parents=True, exist_ok=True)
                    out_path.write_bytes(excel_bytes)
                    new_url = new_filename

                    if pdf_bytes:
                        pdf_out = LOCAL_UPLOADS_DIR / DATASETS_BUCKET / pdf_filename
                        pdf_out.write_bytes(pdf_bytes)
                        pdf_url = pdf_filename
                    else:
                        pdf_url = None
                else:
                    from app.core.storage import _client

                    client = _client()
                    client.storage.from_(DATASETS_BUCKET).upload(
                        path=new_filename,
                        file=excel_bytes,
                        file_options={
                            "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                            "upsert": "true",
                        },
                    )
                    new_url = new_filename

                    if pdf_bytes:
                        client.storage.from_(DATASETS_BUCKET).upload(
                            path=pdf_filename,
                            file=pdf_bytes,
                            file_options={
                                "content-type": "application/pdf",
                                "upsert": "true",
                            },
                        )
                        pdf_url = pdf_filename
                    else:
                        pdf_url = None

                # 7. Update Dataset
                dataset.excel_url = new_url
                dataset.pdf_url = pdf_url
                dataset.status = DatasetStatus.ready
                dataset.error_message = None  # an earlier try may have failed
                await session.commit()

                # 8. Notify WebSocket
                try:
                    await ws_manager.publish_tenant_event(
                        str(dataset.tenant_id),
                        "dataset_excel_ready",
                        {"dataset_id": str(dataset.id)},
                    )
                except Exception:
                    pass

            except Exception as exc:
                logger.exception(f"Generate AI Excel failed: {exc}")
                # It is only a failure for people when no other try follows
                if task.request.retries >= task.max_retries:
                    try:
                        dataset.status = DatasetStatus.error
                        dataset.error_message = str(exc)[:500]
                        await session.commit()
                    except Exception:
                        pass
                # Let Celery handle the retry — don't swallow it
                raise task.retry(exc=exc)

    except Retry:
        # Re-raise Celery Retry so it's properly handled
        raise
    except Exception as exc:
        logger.exception(f"Unhandled error in generate_ai_excel_task: {exc}")


@shared_task(bind=True, max_retries=3)
def evaluate_single_alert_task(self, alert_id: str, user_id: str):

    asyncio.run(_evaluate_single_alert(alert_id, user_id))


async def _evaluate_single_alert(alert_id: str, user_id: str):
    from sqlalchemy import select

    from app.db.session import AsyncSessionLocal
    from app.models.dataset import Dataset
    from app.models.dataset_alert import ALERT_CONDITIONS, DatasetAlert
    from app.models.notification import Notification
    from app.services.dataset import DatasetService
    from app.services.ingestion.duckdb_engine import DuckDBEngine

    async with AsyncSessionLocal() as db:
        res = await db.execute(select(DatasetAlert).where(DatasetAlert.id == alert_id))
        alert = res.scalars().first()
        if not alert or not alert.is_active:
            return

        res2 = await db.execute(
            select(Dataset).where(
                Dataset.id == alert.dataset_id, Dataset.tenant_id == alert.tenant_id,
            ),
        )
        dataset = res2.scalars().first()
        if not dataset:
            return

        if alert.condition not in ALERT_CONDITIONS:
            logger.warning(f"Skipping alert {alert_id}: invalid condition")
            return

        try:
            ds_service = DatasetService(db)
            df = await ds_service.load_dataframe(dataset)

            # Use DuckDB to evaluate
            col = alert.metric_column.replace('"', '""')
            sql = f'SELECT count(*) as breaches FROM data WHERE "{col}" {alert.condition} {alert.threshold_value}'
            import asyncio

            query_result = await asyncio.to_thread(
                DuckDBEngine.execute_query,
                df,
                sql,
                "data",
                100,
            )

            breaches = 0
            if query_result.get("rows") and len(query_result["rows"]) > 0:
                breaches = query_result["rows"][0][0]

            if breaches > 0:
                # Create notification
                notif = Notification(
                    tenant_id=alert.tenant_id,
                    user_id=user_id,
                    title=f"Alert Breached: {alert.name}",
                    message=f"Found {breaches} rows where {alert.metric_column} {alert.condition} {alert.threshold_value} in {dataset.name}",
                    type="alert",
                    action_url=f"/owner/dashboard/datasets/{dataset.id}",
                )
                db.add(notif)
                await db.commit()
        except Exception:
            import logging

            logging.getLogger(__name__).exception("Failed to evaluate alert")
