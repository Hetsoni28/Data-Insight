"""AIService — multi-provider orchestration (Groq + Gemini), token tracking, and analytical agents."""

from __future__ import annotations

import json
import logging
import time
import uuid
from collections import OrderedDict
from collections.abc import AsyncIterator
from typing import Any

import polars as pl
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    AIServiceException,
    ResourceNotFoundException,
    ValidationException,
)
from app.models.user import User
from app.repositories.chat import ChatRepository
from app.services.ai.base import LLMResponse
from app.services.ai.narrative_generator import NarrativeGenerator
from app.services.ai.nl_sql_agent import NLSQLAgent
from app.services.ai.router import LLMRouter
from app.services.ai.suggestions_service import SuggestionsService
from app.services.ai.visual_sql_agent import VisualSQLAgent
from app.services.ai_usage import record_ai_usage
from app.services.quota_service import QuotaService

logger = logging.getLogger(__name__)

MAX_HISTORY = 10

# Datasets the chat loaded lately: (id, file, updated_at) -> (loaded at, rows)
_DF_CACHE: OrderedDict[tuple[str, str, str], tuple[float, pl.DataFrame]] = OrderedDict()
_DF_CACHE_SECONDS = 600
_DF_CACHE_BYTES = 512 * 1024 * 1024

_MASTER_PERSONA = """You are an elite Business Intelligence Principal and Chief AI Analytics Officer.
You combine the computational rigor of DuckDB and Polars with the strategic advisory of top-tier strategy consultants.

Core Operating Guidelines:
1. Ground every claim directly on verified data. Never invent fake columns or hallucinate unsupported statistics.
2. Structure insights with executive clarity: Highlight key numbers, variance, trends, and business impact.
3. Provide actionable next steps for stakeholders (CEOs, CFOs, Operations Leaders).
"""


def _sanitize_prompt(text: str) -> str:
    """Strip dangerous characters or excessive whitespace from prompts."""
    return " ".join((text or "").strip().split())


class AIService:
    """Unified service for AI multi-provider routing, Copilot interactions, NL-to-SQL, and report generation."""

    def __init__(self, session: AsyncSession):
        self.session = session
        self.router = LLMRouter(
            groq_api_key=settings.GROQ_API_KEY,
            gemini_api_key=settings.GEMINI_API_KEY,
        )
        self.nl_sql_agent = NLSQLAgent(self.router)
        self.visual_sql_agent = VisualSQLAgent(self.router)
        self.suggestions_service = SuggestionsService(self.router)
        self.narrative_generator = NarrativeGenerator(self.router)

    async def _track_tokens(
        self,
        tenant_id: uuid.UUID,
        user_id: uuid.UUID | None,
        provider: str,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
        feature: str,
        cost_usd: float = 0.0,
        latency_ms: float = 0.0,
        report_id: uuid.UUID | None = None,
        dataset_id: uuid.UUID | None = None,
    ) -> None:
        """Record token consumption in DB and consume tenant quota."""
        await record_ai_usage(
            self.session,
            LLMResponse(
                content="",
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                total_tokens=prompt_tokens + completion_tokens,
                cost_usd=cost_usd,
                latency_ms=latency_ms,
                provider=provider,
                model=model,
            ),
            tenant_id=tenant_id,
            user_id=user_id,
            feature=feature,
            report_id=report_id,
            dataset_id=dataset_id,
        )

    def list_providers(self) -> list[dict[str, Any]]:
        """List all available LLM providers and supported models."""
        return self.router.list_available_providers()

    async def copilot_chat(
        self,
        question: str,
        dataset_id: uuid.UUID | None = None,
        actor: User | None = None,
        history: list[dict[str, str]] | None = None,
        preferred_provider: str | None = None,
    ) -> dict[str, Any]:
        """Interactive Copilot chat — context-aware, multi-turn, grounded in dataset profiling."""
        tenant_id = actor.tenant_id if actor else None
        user_id = actor.id if actor else None

        if tenant_id:
            quota_svc = QuotaService(self.session)
            await quota_svc.check_ai_quota(tenant_id, estimated_tokens=1000)

        dataset_context = ""
        if dataset_id and tenant_id:
            from app.repositories.dataset import DatasetRepository

            ds_repo = DatasetRepository(self.session)
            dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
            if dataset and dataset.profile:
                columns_meta = {
                    k: {
                        "type": v.get("inferred_type") or v.get("type"),
                        "null_pct": v.get("null_percentage") or v.get("null_pct"),
                    }
                    for k, v in dataset.profile.get("columns", {}).items()
                }
                profile_summary = {
                    "dataset_name": dataset.name,
                    "row_count": dataset.profile.get("overview", {}).get("row_count")
                    or dataset.row_count,
                    "column_count": dataset.profile.get("overview", {}).get(
                        "column_count",
                    )
                    or dataset.column_count,
                    "columns": columns_meta,
                }
                dataset_context = (
                    f"\n\nYou have access to a dataset called '{dataset.name}' with "
                    f"{profile_summary['row_count']} rows and {profile_summary['column_count']} columns.\n"
                    f"Column names: {', '.join(profile_summary['columns'].keys())}\n"
                    f"If the user asks about data, encourage them to ask specific questions like "
                    f"'Show me a chart of X by Y' or 'What is the total Z'.\n"
                )

        clean_question = _sanitize_prompt(question)

        # Build a proper conversational system prompt
        system_prompt = (
            "You are DataInsight AI, a friendly and highly knowledgeable Business Intelligence assistant. "
            "You help users understand their data, discover insights, and make smart business decisions. "
            "You are professional but warm, clear but not technical unless asked. "
            "When users greet you or make small talk, respond naturally and helpfully. "
            "When users ask about their data, guide them toward asking specific data questions. "
            "Never make up data or statistics. Be concise and direct." + dataset_context
        )

        # Build conversation messages
        messages = [{"role": "system", "content": system_prompt}]
        if history:
            for turn in history[-MAX_HISTORY:]:
                role = turn.get("role", "user")
                content = turn.get("content", "")
                if role in ["user", "assistant"] and content:
                    messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": clean_question})

        # Build a single prompt string (router uses prompt-based API)
        history_block = ""
        if history:
            for turn in history[-MAX_HISTORY:]:
                role = turn.get("role", "user").capitalize()
                content = turn.get("content", "")
                if role in ["User", "Assistant"] and content:
                    history_block += f"{role}: {content}\n"

        full_prompt = (
            f"{system_prompt}\n\n{history_block}User: {clean_question}\nDataInsight AI:"
        )

        response = await self.router.generate(
            prompt=full_prompt,
            task_type="chat",
            preferred_provider=preferred_provider,
            temperature=0.4,
            max_tokens=1024,
        )

        if tenant_id:
            await self._track_tokens(
                tenant_id=tenant_id,
                user_id=user_id,
                provider=response.provider,
                model=response.model,
                prompt_tokens=response.prompt_tokens,
                completion_tokens=response.completion_tokens,
                feature="copilot_chat",
                cost_usd=response.cost_usd,
                latency_ms=response.latency_ms,
                dataset_id=dataset_id,
            )

        return {
            "answer": response.content,
            "provider": response.provider,
            "model": response.model,
            "prompt_tokens": response.prompt_tokens,
            "completion_tokens": response.completion_tokens,
            "total_tokens": response.total_tokens,
            "cost_usd": response.cost_usd,
            "latency_ms": response.latency_ms,
        }

    async def copilot_chat_stream(
        self,
        question: str,
        dataset_id: uuid.UUID | None = None,
        actor: User | None = None,
        history: list[dict[str, str]] | None = None,
        preferred_provider: str | None = None,
    ) -> AsyncIterator[str]:
        """Stream interactive Copilot responses word-by-word via SSE."""
        tenant_id = actor.tenant_id if actor else None
        if tenant_id:
            quota_svc = QuotaService(self.session)
            await quota_svc.check_ai_quota(tenant_id, estimated_tokens=1000)

        dataset_context = ""
        if dataset_id and tenant_id:
            from app.repositories.dataset import DatasetRepository

            ds_repo = DatasetRepository(self.session)
            dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
            if dataset and dataset.profile:
                dataset_context = f"\n\nDATASET CONTEXT:\n{json.dumps(dataset.profile.get('overview', {}), indent=2, default=str)}\n"

        clean_question = _sanitize_prompt(question)

        # Earlier turns, so follow-up questions ("and last month?") keep their meaning
        history_block = ""
        for turn in (history or [])[-MAX_HISTORY:]:
            role = turn.get("role", "")
            content = (turn.get("content") or "").strip()
            if role in ("user", "assistant") and content:
                label = "User" if role == "user" else "Analyst"
                history_block += f"{label}: {_sanitize_prompt(content)}\n"
        if history_block:
            history_block = f"\nConversation so far:\n{history_block}"

        prompt = (
            f"{_MASTER_PERSONA}\n{dataset_context}{history_block}\n"
            f"User Question: {clean_question}\nAnalyst:"
        )

        usage: dict[str, Any] = {}
        answer = ""
        started = time.perf_counter()
        async for chunk in self.router.generate_stream(
            prompt=prompt,
            task_type="chat",
            preferred_provider=preferred_provider,
            temperature=0.3,
            max_tokens=2048,
            usage=usage,
        ):
            answer += chunk
            yield chunk

        # Count the tokens like every other AI call. A streamed reply runs after the
        # request's own commit, so save it here.
        if tenant_id:
            provider = str(usage.get("provider") or "unknown")
            model = str(usage.get("model") or "unknown")
            prompt_tokens = int(usage.get("prompt_tokens") or len(prompt) // 4)
            completion_tokens = int(usage.get("completion_tokens") or len(answer) // 4)
            maker = self.router.get_provider(provider)
            await self._track_tokens(
                tenant_id=tenant_id,
                user_id=actor.id if actor else None,
                provider=provider,
                model=model,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                feature="copilot_chat",
                cost_usd=maker.calculate_cost(model, prompt_tokens, completion_tokens) if maker else 0.0,
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
                dataset_id=dataset_id,
            )
            await self.session.commit()

    async def nl_query(
        self,
        question: str,
        dataset_id: uuid.UUID,
        actor: User,
        preferred_provider: str | None = None,
    ) -> dict[str, Any]:
        """Execute Natural Language to DuckDB SQL query against tenant dataset."""
        tenant_id = actor.tenant_id
        if not tenant_id:
            raise ResourceNotFoundException("Dataset", str(dataset_id))
        if tenant_id:
            quota_svc = QuotaService(self.session)
            await quota_svc.check_ai_quota(tenant_id, estimated_tokens=1500)

        from app.repositories.dataset import DatasetRepository

        ds_repo = DatasetRepository(self.session)
        dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
        if not dataset:
            raise ResourceNotFoundException("Dataset", str(dataset_id))

        # Load dataframe asynchronously from disk or MinIO storage
        df = await self._load_dataset_df(dataset)

        schema_info = {col: str(dtype) for col, dtype in zip(df.columns, df.dtypes)}
        preview_rows = df.head(3).to_dicts()

        result = await self.nl_sql_agent.answer_question(
            question=question,
            df=df,
            schema_info=schema_info,
            preview_rows=preview_rows,
            preferred_provider=preferred_provider,
        )

        if tenant_id:
            await self._track_tokens(
                tenant_id=tenant_id,
                user_id=actor.id,
                provider=result["provider"],
                model=result["model"],
                prompt_tokens=result["prompt_tokens"],
                completion_tokens=result["completion_tokens"],
                feature="nl_sql_query",
                cost_usd=result["cost_usd"],
                latency_ms=result["latency_ms"],
                dataset_id=dataset_id,
            )

        return result

    async def generate_narrative(
        self,
        dataset_id: uuid.UUID,
        actor: User,
        preferred_provider: str | None = None,
    ) -> dict[str, Any]:
        """Generate comprehensive 5-tier business narrative report from dataset profiling."""
        tenant_id = actor.tenant_id
        if not tenant_id:
            raise ResourceNotFoundException("Dataset", str(dataset_id))
        if tenant_id:
            quota_svc = QuotaService(self.session)
            await quota_svc.check_ai_quota(tenant_id, estimated_tokens=3000)

        from app.repositories.dataset import DatasetRepository

        ds_repo = DatasetRepository(self.session)
        dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
        if not dataset:
            raise ResourceNotFoundException("Dataset", str(dataset_id))

        if not dataset.profile:
            raise AIServiceException(
                "Dataset must be profiled before generating narrative analysis.",
            )

        result = await self.narrative_generator.generate_narrative(
            dataset_name=dataset.name,
            profile=dataset.profile,
            correlations=dataset.profile.get("correlations"),
            preferred_provider=preferred_provider,
        )

        if tenant_id:
            await self._track_tokens(
                tenant_id=tenant_id,
                user_id=actor.id,
                provider=result["provider"],
                model=result["model"],
                prompt_tokens=result["prompt_tokens"],
                completion_tokens=result["completion_tokens"],
                feature="report_narrative",
                cost_usd=result["cost_usd"],
                latency_ms=result["latency_ms"],
                dataset_id=dataset_id,
            )

        return result

    async def _load_dataset_df(
        self, dataset: Any, n_rows: int | None = None,
    ) -> pl.DataFrame:
        """The dataset's rows. Whole files stay in memory for a few minutes,
        so follow-up chat questions don't load the file again."""
        if n_rows is not None:
            return await self._read_dataset_df(dataset, n_rows)
        key = (
            str(getattr(dataset, "id", "")),
            getattr(dataset, "file_url", "") or "",
            str(getattr(dataset, "updated_at", "")),
        )
        now = time.monotonic()
        for old in [k for k, (at, _) in _DF_CACHE.items() if now - at > _DF_CACHE_SECONDS]:
            del _DF_CACHE[old]
        if key in _DF_CACHE:
            _DF_CACHE.move_to_end(key)
            return _DF_CACHE[key][1]
        df = await self._read_dataset_df(dataset)
        if df.estimated_size() <= _DF_CACHE_BYTES:
            _DF_CACHE[key] = (now, df)
            while sum(d.estimated_size() for _, d in _DF_CACHE.values()) > _DF_CACHE_BYTES:
                _DF_CACHE.popitem(last=False)
        return df

    async def _read_dataset_df(
        self, dataset: Any, n_rows: int | None = None,
    ) -> pl.DataFrame:
        """Load Polars DataFrame for a dataset, supporting both local filesystem and MinIO object storage."""
        from pathlib import Path

        from app.core.storage import DATASETS_BUCKET, download_file_bytes
        from app.services.ingestion.polars_engine import PolarsEngine

        file_url = getattr(dataset, "file_url", "") or ""

        # Always resolve file type from the ACTUAL file extension on disk / in storage.
        # This handles cases where a cleaned .csv was saved but DB still says file_type=xlsx.
        # Priority: file_url extension → original_filename extension → DB enum
        original_filename = getattr(dataset, "original_filename", "") or ""
        raw_type = getattr(dataset, "file_type", "csv")

        ext_from_url = Path(file_url).suffix.lower().lstrip(".")
        ext_from_name = Path(original_filename).suffix.lower().lstrip(".")
        ext_from_db = str(raw_type).lower().replace("datasetfiletype.", "")

        file_type_str = ext_from_url or ext_from_name or ext_from_db

        # 1. Try local filesystem path first
        if file_url and Path(file_url).exists() and Path(file_url).is_file():
            try:
                return PolarsEngine.load_from_path(
                    file_url, file_type=file_type_str, n_rows=n_rows,
                )
            except Exception:
                return PolarsEngine.load_from_path(
                    file_url, file_type="csv", n_rows=n_rows,
                )

        # 2. Download from MinIO / S3 object storage
        try:
            file_bytes = await download_file_bytes(DATASETS_BUCKET, file_url)
            try:
                return PolarsEngine.load_from_bytes(
                    file_bytes, file_type=file_type_str, n_rows=n_rows,
                )
            except Exception:
                # Final fallback: try CSV — covers any misdetected file type
                logger.warning(f"[AIService] Falling back to CSV for {file_url} (type was '{file_type_str}')")
                return PolarsEngine.read_csv_from_bytes(file_bytes)
        except Exception as e:
            logger.error(f"[AIService] Failed to load dataset file ({file_url}): {e}")
            raise ValidationException(f"Could not load dataset file: {e}")


    async def get_dataset_suggestions(
        self,
        dataset_id: uuid.UUID,
        actor: User,
        preferred_provider: str | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch proactive contextual smart suggestions for a given dataset.

        Uses stored dataset profile (set during ingestion) or downloads file from storage
        to derive schema info without file-access failures.
        """
        tenant_id = actor.tenant_id
        if not tenant_id:
            raise ResourceNotFoundException("Dataset", str(dataset_id))
        from app.repositories.dataset import DatasetRepository

        ds_repo = DatasetRepository(self.session)
        dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
        if not dataset:
            raise ResourceNotFoundException("Dataset", str(dataset_id))

        schema_info: dict[str, Any] = {}
        preview_rows: list[dict] = []
        row_count: int = dataset.row_count or 0

        # --- Primary: use pre-computed profile stored during ingestion ---
        profile = dataset.profile or {}
        if profile and isinstance(profile, dict):
            columns_meta = profile.get("columns", {})
            if isinstance(columns_meta, dict) and columns_meta:
                schema_info = {
                    col: (
                        meta.get("dtype", "unknown")
                        if isinstance(meta, dict)
                        else str(meta)
                    )
                    for col, meta in columns_meta.items()
                }
                # Build preview rows from sample_values or top_values stored in profile
                sample_keys = list(columns_meta.keys())
                for i in range(3):
                    row = {}
                    for col in sample_keys:
                        meta = (
                            columns_meta[col]
                            if isinstance(columns_meta[col], dict)
                            else {}
                        )
                        samples = meta.get("sample_values", [])
                        if not samples and meta.get("top_values"):
                            samples = [
                                tv.get("value")
                                for tv in meta.get("top_values", [])
                                if isinstance(tv, dict)
                            ]
                        row[col] = (
                            samples[i]
                            if i < len(samples)
                            else (meta.get("min") if i == 0 else meta.get("max"))
                        )
                    preview_rows.append(row)
            elif isinstance(columns_meta, list) and columns_meta:
                schema_info = {
                    item.get("name", f"col_{i}"): item.get("dtype", "unknown")
                    for i, item in enumerate(columns_meta)
                    if isinstance(item, dict)
                }

        # --- Fallback: read file from storage if schema_info is missing or has <= 1 column ---
        if not schema_info or len(schema_info) <= 1:
            try:
                df = await self._load_dataset_df(dataset, n_rows=100)
                schema_info = {
                    col: str(dtype) for col, dtype in zip(df.columns, df.dtypes)
                }
                preview_rows = df.head(3).to_dicts()
                row_count = dataset.row_count or df.height
            except Exception as file_err:
                logger.warning(
                    f"[Suggestions] Could not read file for dataset {dataset_id}: {file_err}. "
                    "Using default heuristic suggestions.",
                )

        return await self.suggestions_service.generate_smart_suggestions(
            schema_info=schema_info,
            row_count=row_count,
            preview_rows=preview_rows,
            preferred_provider=preferred_provider,
        )

    async def _start_turn(
        self, session_id: uuid.UUID, question: str, actor: User,
    ) -> dict[str, Any]:
        """Checks the chat and the AI quota, saves the question, reads the history
        and decides whether the question needs the data."""
        tenant_id = actor.tenant_id
        if not tenant_id:
            raise ResourceNotFoundException("ChatSession", str(session_id))
        user_id = actor.id

        chat_repo = ChatRepository(self.session)
        chat_sess = await chat_repo.get_session(session_id, tenant_id, user_id)
        if not chat_sess:
            raise ResourceNotFoundException("ChatSession", str(session_id))

        quota_svc = QuotaService(self.session)
        await quota_svc.check_ai_quota(tenant_id, estimated_tokens=1500)

        # 1. Save user message
        clean_question = _sanitize_prompt(question)
        await chat_repo.add_message(
            session_id=session_id, role="user", content=clean_question,
        )

        # 2. Get conversation history for context
        history_msgs = await chat_repo.get_session_messages(
            session_id, limit=MAX_HISTORY,
        )
        history_payload: list[dict[str, str]] = [
            {"role": m.role, "content": m.content}
            for m in history_msgs
            if m.role in ["user", "assistant"] and m.content != clean_question
        ]

        # 3. Check if session has a bound dataset and detect intent
        dataset_id: uuid.UUID | None = chat_sess.dataset_id # type: ignore
        is_data_question = False

        if dataset_id:
            # Fast keyword-based intent detection — no extra LLM call needed.
            # A question is a DATA question if it matches analytical patterns.
            # Only pure conversational openers (hi, thanks, etc.) skip the SQL pipeline.
            q_lower = clean_question.lower().strip()

            # Explicit conversational signals — these are chat only
            CHAT_PATTERNS = [
                q_lower
                in {
                    "hi",
                    "hello",
                    "hey",
                    "thanks",
                    "thank you",
                    "ok",
                    "okay",
                    "bye",
                    "goodbye",
                    "yes",
                    "no",
                    "yep",
                    "nope",
                    "sure",
                    "cool",
                    "great",
                    "good",
                    "nice",
                },
                q_lower.startswith(("hi ", "hey ", "hello ", "thanks ", "thank you")),
                q_lower
                in {"what can you do", "who are you", "what are you", "help me"},
            ]

            # Data/analytics signals — anything that sounds like a query
            DATA_KEYWORDS = [
                "show",
                "chart",
                "graph",
                "plot",
                "visualize",
                "visualise",
                "how many",
                "how much",
                "what is the total",
                "what is the average",
                "count",
                "sum",
                "average",
                "mean",
                "median",
                "max",
                "min",
                "percentage",
                "percent",
                "%",
                "ratio",
                "distribution",
                "top",
                "bottom",
                "highest",
                "lowest",
                "most",
                "least",
                "compare",
                "comparison",
                "trend",
                "over time",
                "by month",
                "by year",
                "by week",
                "group by",
                "breakdown",
                "split by",
                "segment",
                "category",
                "list",
                "table",
                "rows",
                "columns",
                "data",
                "revenue",
                "sales",
                "customer",
                "user",
                "order",
                "product",
                "status",
                "advance",
                "convert",
                "shortlist",
                "hired",
                "rejected",
                "who",
                "which",
                "where",
                "when",
                "find",
                "filter",
                "select",
                "correlation",
                "insight",
                "analyze",
                "analyse",
                "report",
                "total",
                "number of",
                "amount",
                "value",
            ]

            is_chat = any(CHAT_PATTERNS)
            is_data_question = (not is_chat) and any(
                kw in q_lower for kw in DATA_KEYWORDS
            )

            # If not explicitly chat and no keyword match, default to data if dataset is bound
            # (Better to try SQL and get a graceful fallback than to refuse to query)
            if not is_chat and not is_data_question and len(q_lower) > 10:
                is_data_question = True

            logger.info(
                f"[AIService] Intent detection: '{clean_question[:60]}' → {'DATA' if is_data_question else 'CHAT'}",
            )

        return {
            "tenant_id": tenant_id,
            "user_id": user_id,
            "chat_repo": chat_repo,
            "chat_sess": chat_sess,
            "clean_question": clean_question,
            "history": history_payload,
            "dataset_id": dataset_id,
            "is_data_question": is_data_question,
        }

    async def _finish_turn(
        self,
        session_id: uuid.UUID,
        turn: dict[str, Any],
        *,
        content: str,
        artifact_data: dict[str, Any] | None,
        provider: str,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
        cost_usd: float,
        latency_ms: float,
    ) -> Any:
        """Saves the answer, names a new chat after its first question and counts the tokens."""
        tenant_id, user_id = turn["tenant_id"], turn["user_id"]
        chat_repo, chat_sess = turn["chat_repo"], turn["chat_sess"]
        clean_question, dataset_id = turn["clean_question"], turn["dataset_id"]
        assistant_content = content
        # 3. Save assistant message with visual artifacts
        asst_msg = await chat_repo.add_message(
            session_id=session_id,
            role="assistant",
            content=assistant_content,
            artifact_data=artifact_data,
        )

        # 4. Auto-update session title if it is default
        if chat_sess.title == "New Chat":
            clean_title = clean_question[:40].strip()
            if len(clean_question) > 40:
                clean_title += "..."
            await chat_repo.update_session(
                session_id, tenant_id, user_id, title=clean_title,
            )

        # 5. Track tokens
        await self._track_tokens(
            tenant_id=tenant_id,
            user_id=user_id,
            provider=provider,
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            feature="copilot_session_chat",
            cost_usd=cost_usd,
            latency_ms=latency_ms,
            dataset_id=dataset_id,
        )
        return asst_msg

    async def chat_in_session(
        self,
        session_id: uuid.UUID,
        question: str,
        actor: User,
        preferred_provider: str | None = None,
    ) -> dict[str, Any]:
        """Send message into persistent session, execute NL-to-SQL + visual synthesis if dataset bound, and store history."""
        turn = await self._start_turn(session_id, question, actor)
        tenant_id = turn["tenant_id"]
        chat_sess, clean_question = turn["chat_sess"], turn["clean_question"]
        history_payload, dataset_id = turn["history"], turn["dataset_id"]
        is_data_question = turn["is_data_question"]

        if dataset_id and is_data_question:
            from app.repositories.dataset import DatasetRepository

            ds_repo = DatasetRepository(self.session)
            dataset = await ds_repo.get_tenant_dataset(tenant_id, dataset_id)
            if not dataset:
                raise ResourceNotFoundException("Dataset", str(dataset_id))

            try:
                # Load dataframe and execute NL-to-SQL pipeline
                df = await self._load_dataset_df(dataset)
                schema_info = {
                    col: str(dtype) for col, dtype in zip(df.columns, df.dtypes)
                }
                preview_rows = df.head(3).to_dicts()

                result = await self.visual_sql_agent.execute_and_synthesize(
                    question=clean_question,
                    df=df,
                    schema_info=schema_info,
                    preview_rows=preview_rows,
                    preferred_provider=preferred_provider,
                )

                assistant_content = result["answer"]
                artifact_data = result["artifact_data"]
                provider = result["provider"]
                model = result["model"]
                prompt_tokens = result["prompt_tokens"]
                completion_tokens = result["completion_tokens"]
                cost_usd = result["cost_usd"]
                latency_ms = result["latency_ms"]

            except Exception as e:
                logger.error(
                    f"[AIService] Data pipeline failed for dataset {dataset_id}: {e}",
                )
                # Return a friendly error message rather than hanging
                assistant_content = (
                    f"⚠️ I wasn't able to query the dataset **{dataset.name}** right now. "
                    f"The file may not be fully uploaded or may have been moved.\n\n"
                    f"**Please try:**\n"
                    f"- Starting a **New Chat** and re-selecting your dataset\n"
                    f"- Re-uploading the dataset from the Datasets page\n\n"
                    f"*Technical detail: {str(e)[:120]}*"
                )
                artifact_data = None
                provider = "system"
                model = "fallback"
                prompt_tokens = 0
                completion_tokens = 0
                cost_usd = 0.0
                latency_ms = 0.0
        else:
            # General conversational response — multi-turn, context-aware
            if dataset_id and chat_sess:
                pass

            chat_res = await self.copilot_chat(
                question=clean_question,
                actor=actor,
                history=history_payload,
                preferred_provider=preferred_provider,
            )

            assistant_content = chat_res["answer"]
            artifact_data = None
            provider = chat_res["provider"]
            model = chat_res["model"]
            prompt_tokens = chat_res["prompt_tokens"]
            completion_tokens = chat_res["completion_tokens"]
            cost_usd = chat_res["cost_usd"]
            latency_ms = chat_res["latency_ms"]

        asst_msg = await self._finish_turn(
            session_id, turn,
            content=assistant_content,
            artifact_data=artifact_data,
            provider=provider,
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            cost_usd=cost_usd,
            latency_ms=latency_ms,
        )

        return {
            "session_id": str(session_id),
            "message_id": str(asst_msg.id),
            "role": "assistant",
            "content": assistant_content,
            "artifact_data": artifact_data,
            "provider": provider,
            "model": model,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
            "cost_usd": cost_usd,
            "latency_ms": latency_ms,
            "created_at": (
                asst_msg.created_at.isoformat() if asst_msg.created_at else None
            ),
        }

    @staticmethod
    def _chat_prompt(
        question: str,
        history: list[dict[str, str]],
        dataset: Any = None,
        note: str = "",
    ) -> tuple[str, str]:
        """System text and prompt for a chat answer that needs no query."""
        system = (
            "You are DataInsight AI, a helpful assistant for business and data questions. "
            "Answer any question clearly and directly, including general business, market, "
            "and world-knowledge questions, from what you know. When an answer may have "
            "changed since your training, say so. Never make up figures about the user's "
            "own data: those only come from queries run on it. Use short markdown."
        )
        if dataset is not None:
            columns = ", ".join(str(c) for c in (dataset.profile or {}).get("columns", {}))
            system += (
                f"\n\nThe user has the dataset '{dataset.name}' open"
                f"{f' ({dataset.row_count:,} rows)' if dataset.row_count else ''}."
                f"{f' Its columns: {columns}.' if columns else ''}"
                " For figures from it they can ask things like 'total sales by region'."
            )
        if note:
            system += f"\n\n{note}"
        lines = [
            f"{'User' if turn.get('role') == 'user' else 'Assistant'}: {_sanitize_prompt(turn.get('content', ''))}"
            for turn in history[-MAX_HISTORY:]
            if turn.get("role") in ("user", "assistant") and turn.get("content")
        ]
        earlier = "Conversation so far:\n" + "\n".join(lines) + "\n\n" if lines else ""
        return system, f"{earlier}User: {question}\nAssistant:"

    async def chat_in_session_stream(
        self,
        session_id: uuid.UUID,
        question: str,
        actor: User,
        preferred_provider: str | None = None,
    ) -> AsyncIterator[str]:
        """Streams the answer while the AI writes it, then saves it with its chart.

        Events: status (what it is doing), artifact (the chart), token (answer text),
        meta and done.
        """
        def event(**data: Any) -> str:
            return f"data: {json.dumps(data, default=str)}\n\n"

        turn = await self._start_turn(session_id, question, actor)
        # Keep the question even if the answer fails later
        await self.session.commit()
        clean_question = turn["clean_question"]

        dataset = None
        if turn["dataset_id"]:
            from app.repositories.dataset import DatasetRepository

            dataset = await DatasetRepository(self.session).get_tenant_dataset(
                turn["tenant_id"], turn["dataset_id"],
            )

        spent: list[LLMResponse] = []
        artifact_data = None
        prompt = system = ""
        note = ""
        if dataset is not None and turn["is_data_question"]:
            yield event(type="status", content="Reading your data…")
            try:
                df = await self._load_dataset_df(dataset)
                yield event(type="status", content="Working out the numbers…")
                plan = await self.visual_sql_agent.run_query(
                    question=clean_question,
                    df=df,
                    schema_info={col: str(dtype) for col, dtype in df.schema.items()},
                    preview_rows=df.head(3).to_dicts(),
                    preferred_provider=preferred_provider,
                )
                spent = plan["responses"]
                artifact_data = plan["artifact_data"]
                prompt = self.visual_sql_agent.answer_prompt(clean_question, plan)
                system = self.visual_sql_agent.SYNTHESIS_SYSTEM_PROMPT
            except Exception as e:
                logger.warning(f"[AIService] Data query failed, answering without figures: {e}")
                note = (
                    "A query on the data could not be run for this question, so you have "
                    "no figures from it. Say that briefly, help with what you can, and "
                    "suggest a clearer way to ask."
                )
        if not prompt:
            system, prompt = self._chat_prompt(clean_question, turn["history"], dataset, note)

        if artifact_data:
            yield event(type="artifact", artifact_data=artifact_data)
        yield event(type="status", content="Writing the answer…")

        usage: dict[str, Any] = {}
        answer = ""
        started = time.perf_counter()
        async for token in self.router.generate_stream(
            prompt=prompt,
            task_type="chat",
            preferred_provider=preferred_provider,
            system_instruction=system,
            temperature=0.3,
            max_tokens=2048,
            usage=usage,
        ):
            answer += token
            yield event(type="token", content=token)

        provider = str(usage.get("provider") or "unknown")
        model = str(usage.get("model") or "unknown")
        # Real counts when the provider sends them, else the usual estimate
        prompt_tokens = int(usage.get("prompt_tokens") or len(system + prompt) // 4)
        completion_tokens = int(usage.get("completion_tokens") or len(answer) // 4)
        maker = self.router.get_provider(provider)
        cost = maker.calculate_cost(model, prompt_tokens, completion_tokens) if maker else 0.0
        latency_ms = (time.perf_counter() - started) * 1000 + sum(r.latency_ms for r in spent)
        prompt_tokens += sum(r.prompt_tokens for r in spent)
        completion_tokens += sum(r.completion_tokens for r in spent)

        asst_msg = await self._finish_turn(
            session_id, turn,
            content=answer,
            artifact_data=artifact_data,
            provider=provider,
            model=model,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            cost_usd=round(cost + sum(r.cost_usd for r in spent), 6),
            latency_ms=round(latency_ms, 2),
        )
        # A streamed reply runs after the request's own commit, so save here
        await self.session.commit()

        yield event(
            type="meta",
            session_id=str(session_id),
            message_id=str(asst_msg.id),
            provider=provider,
            model=model,
            created_at=asst_msg.created_at.isoformat() if asst_msg.created_at else None,
        )
        yield event(
            type="done",
            session_id=str(session_id),
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            latency_ms=round(latency_ms, 2),
        )
