import io
import uuid

import pandas as pd
from asgiref.sync import async_to_sync

from app.core.ai import generate_structured_report
from app.core.storage import DATASETS_BUCKET, download_file_bytes
from app.db.session import AsyncSessionLocal
from app.models.dataset import Dataset, DatasetFileType
from app.models.report import Report, ReportStatus
from app.worker.celery_app import celery_app


async def _process_ai_report(
    tenant_id: str, report_id: str, dataset_id: str, report_category: str,
):
    """Core async logic for processing AI reports based on category.
    """
    async with AsyncSessionLocal() as db:
        from sqlalchemy import select

        # 1. Fetch Report and Dataset
        r_stmt = select(Report).where(
            Report.id == uuid.UUID(report_id), Report.tenant_id == uuid.UUID(tenant_id),
        )
        report = (await db.execute(r_stmt)).scalars().first()
        if not report:
            return

        d_stmt = select(Dataset).where(
            Dataset.id == uuid.UUID(dataset_id),
            Dataset.tenant_id == uuid.UUID(tenant_id),
        )
        dataset = (await db.execute(d_stmt)).scalars().first()
        if not dataset:
            report.status = ReportStatus.error
            report.error_message = "Dataset not found"
            await db.commit()
            return

        uses_ai = report_category in ["executive", "ai-insight", "dashboard"]
        try:
            if uses_ai:
                from app.services.quota_service import QuotaService

                await QuotaService(db).check_ai_quota(dataset.tenant_id)

            # 2. Download and parse Dataset (limiting to 1000 rows for token limits for now,
            # though Gemini supports millions, Pandas read overhead exists)
            file_bytes = await download_file_bytes(DATASETS_BUCKET, dataset.file_url)
            file_buffer = io.BytesIO(file_bytes)

            from pathlib import Path as _Path
            ext = _Path(dataset.file_url).suffix.lower().lstrip(".")
            if not ext and dataset.original_filename:
                ext = _Path(dataset.original_filename).suffix.lower().lstrip(".")
            if not ext:
                ext = str(dataset.file_type.value if hasattr(dataset.file_type, "value") else dataset.file_type).lower()

            try:
                if ext in ["xlsx", "xls", "excel"]:
                    df = pd.read_excel(file_buffer)
                elif ext in ["json", "ndjson"]:
                    df = pd.read_json(file_buffer)
                else:
                    df = pd.read_csv(file_buffer)
            except Exception as e:
                # Fallback to CSV if zip/excel parsing fails
                file_buffer.seek(0)
                df = pd.read_csv(file_buffer)

            # Sample the data to fit comfortably and quickly in context (first 5000 rows max)
            sample_df = df.head(5000)
            csv_data = sample_df.to_csv(index=False)

            # Data stats
            total_rows = len(df)
            total_cols = len(df.columns)

            # 3. Choose the appropriate AI schema and prompt
            if report_category == "executive":
                prompt = f"""
                You are an elite Enterprise Business Analyst.
                Analyze the following dataset and generate an Executive Summary Report.
                Dataset Info: {dataset.name} ({total_rows} rows, {total_cols} columns).
                Below is a sample of the data (up to 5000 rows):
                
                {csv_data}
                
                Generate a highly professional, detailed executive summary matching the requested JSON structure exactly. 
                Do not include markdown blocks, just the raw JSON.
                """
                schema = {
                    "type": "OBJECT",
                    "properties": {
                        "companyOverview": {"type": "STRING"},
                        "datasetSummary": {"type": "STRING"},
                        "businessHighlights": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "executiveKPIs": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "label": {"type": "STRING"},
                                    "value": {"type": "STRING"},
                                    "trend": {"type": "STRING"},
                                },
                            },
                        },
                        "revenueOverview": {"type": "STRING"},
                        "profitAnalysis": {"type": "STRING"},
                        "growthAnalysis": {"type": "STRING"},
                        "topInsights": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "businessOpportunities": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "potentialRisks": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "keyRecommendations": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "managementActionPlan": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "executiveConclusion": {"type": "STRING"},
                    },
                    "required": [
                        "companyOverview",
                        "datasetSummary",
                        "businessHighlights",
                        "executiveKPIs",
                        "revenueOverview",
                        "profitAnalysis",
                        "growthAnalysis",
                        "topInsights",
                        "businessOpportunities",
                        "potentialRisks",
                        "keyRecommendations",
                        "managementActionPlan",
                        "executiveConclusion",
                    ],
                }

            elif report_category == "ai-insight":
                prompt = f"""
                You are a world-class Data Scientist.
                Perform a Deep AI Data Profiling and Analysis on the following dataset.
                Dataset Info: {dataset.name} ({total_rows} rows, {total_cols} columns).
                Below is a sample of the data (up to 5000 rows):
                
                {csv_data}
                
                Generate a highly professional AI Analysis Report matching the requested JSON structure exactly.
                """
                schema = {
                    "type": "OBJECT",
                    "properties": {
                        "missingValues": {"type": "STRING"},
                        "outliers": {"type": "STRING"},
                        "dataDistribution": {"type": "STRING"},
                        "correlations": {"type": "STRING"},
                        "businessTrends": {"type": "STRING"},
                        "seasonality": {"type": "STRING"},
                        "customerBehavior": {"type": "STRING"},
                        "salesPerformance": {"type": "STRING"},
                        "departmentPerformance": {"type": "STRING"},
                        "revenueDrivers": {"type": "STRING"},
                        "profitability": {"type": "STRING"},
                        "businessRisks": {"type": "STRING"},
                        "anomalyDetection": {"type": "STRING"},
                        "aiInsights": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "businessRecommendations": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "forecastOpportunities": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                        },
                        "confidenceScores": {
                            "type": "OBJECT",
                            "properties": {
                                "dataQuality": {"type": "INTEGER"},
                                "predictability": {"type": "INTEGER"},
                                "overallConfidence": {"type": "INTEGER"},
                            },
                        },
                    },
                    "required": [
                        "missingValues",
                        "outliers",
                        "dataDistribution",
                        "correlations",
                        "businessTrends",
                        "seasonality",
                        "customerBehavior",
                        "salesPerformance",
                        "departmentPerformance",
                        "revenueDrivers",
                        "profitability",
                        "businessRisks",
                        "anomalyDetection",
                        "aiInsights",
                        "businessRecommendations",
                        "forecastOpportunities",
                        "confidenceScores",
                    ],
                }
            elif report_category == "dashboard":
                prompt = f"""
                You are a Senior Data Visualization Expert.
                Analyze the following dataset and generate a dynamic BI Dashboard configuration.
                Dataset Info: {dataset.name} ({total_rows} rows, {total_cols} columns).
                Below is a sample of the data (up to 5000 rows):
                
                {csv_data}
                
                Generate a professional BI dashboard: a title, a 2-3 sentence summary and 4 to 6 charts.
                Each chart needs a chartType of "bar", "line", "pie" or "area", axis keys taken from the
                dataset's real column names, and 3 to 12 data points of {{"name", "value"}} computed from the data.
                """
                schema = {
                    "type": "OBJECT",
                    "properties": {
                        "dashboardTitle": {"type": "STRING"},
                        "dashboardSummary": {"type": "STRING"},
                        "charts": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "chartId": {"type": "STRING"},
                                    "title": {"type": "STRING"},
                                    "chartType": {
                                        "type": "STRING",
                                        "enum": ["bar", "line", "pie", "area"],
                                    },
                                    "description": {"type": "STRING"},
                                    "xAxisKey": {"type": "STRING"},
                                    "yAxisKey": {"type": "STRING"},
                                    "data": {
                                        "type": "ARRAY",
                                        "items": {
                                            "type": "OBJECT",
                                            "properties": {
                                                "name": {"type": "STRING"},
                                                "value": {"type": "NUMBER"},
                                            },
                                            "required": ["name", "value"],
                                        },
                                    },
                                },
                                "required": ["chartId", "title", "chartType", "xAxisKey", "yAxisKey", "data"],
                            },
                        },
                    },
                    "required": ["dashboardTitle", "dashboardSummary", "charts"],
                }

            if uses_ai:
                ai_blueprint, ai_response = generate_structured_report(prompt, schema)

                from app.services.ai_usage import record_ai_usage

                report.ai_tokens_used = ai_response.total_tokens
                await record_ai_usage(
                    db,
                    ai_response,
                    tenant_id=report.tenant_id,
                    user_id=report.created_by_id,
                    feature="report_generation",
                    report_id=report.id,
                    dataset_id=dataset.id,
                )

            elif report_category in ["forecast", "trend_forecast"]:
                # Use real Machine Learning Time-Series Forecasting Engine
                from app.services.analytics.forecasting_engine import ForecastingEngine

                ai_blueprint = ForecastingEngine.fit_and_forecast(df, horizon=6)
            else:
                raise ValueError(f"Unsupported report category: {report_category}")

            # 5. Save blueprint to database
            report.ai_blueprint = ai_blueprint
            report.progress = 100

            # 6. Generate Excel output file and upload to storage so output_url is set
            try:
                from app.core.excel_generator import generate_excel_from_blueprint
                from app.core.storage import REPORTS_BUCKET, report_storage_path, upload_file

                excel_buffer = generate_excel_from_blueprint(ai_blueprint, report.title or "Report")
                excel_bytes = excel_buffer.read()

                safe_title = "".join(
                    c if c.isalnum() or c in ("_", "-") else "_"
                    for c in (report.title or "report")
                )[:60]
                dest_path = report_storage_path(
                    uuid.UUID(tenant_id),
                    uuid.UUID(report_id),
                    f"{safe_title}.xlsx",
                )
                stored_path = await upload_file(
                    bucket=REPORTS_BUCKET,
                    file_bytes=excel_bytes,
                    destination_path=dest_path,
                    content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
                report.output_url = stored_path
                report.output_size_bytes = len(excel_bytes)
                # Also record in generation_config so the download endpoint can find it
                existing_config = report.generation_config or {}
                report.generation_config = {**existing_config, "output_file_url": stored_path}
            except Exception as upload_err:
                import logging
                logging.getLogger(__name__).warning(
                    f"[ai_report] Excel upload failed for report {report_id}: {upload_err} — report still marked ready"
                )

            report.status = ReportStatus.ready
            await db.commit()

            from app.services.report_delivery import deliver_scheduled_report

            await deliver_scheduled_report(db, report)

        except Exception as e:
            import traceback

            traceback.print_exc()
            report.status = ReportStatus.error
            report.error_message = str(e)
            await db.commit()


@celery_app.task(name="generate_executive_summary")
def generate_executive_summary_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "executive")


@celery_app.task(name="generate_ai_analysis")
def generate_ai_analysis_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "ai-insight")


@celery_app.task(name="generate_bi_dashboard")
def generate_bi_dashboard_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "dashboard")


@celery_app.task(name="generate_trend_forecast")
def generate_trend_forecast_task(tenant_id: str, report_id: str, dataset_id: str):
    async_to_sync(_process_ai_report)(tenant_id, report_id, dataset_id, "forecast")
