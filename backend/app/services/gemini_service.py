import logging
import os
import uuid
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import cast

from google import genai
from google.genai import types
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.config import settings
from app.models.ai_token_usage import AITokenUsage
from app.models.tenant import Tenant
from app.models.user import User
from app.services.platform_stats import utc_now

GEMINI_API_KEY = settings.GEMINI_API_KEY or ""
logger = logging.getLogger(__name__)


class GeminiService:
    def __init__(self):
        self.client = None
        if GEMINI_API_KEY:
            self.client = genai.Client(api_key=GEMINI_API_KEY)
        self.model_name = settings.GEMINI_DEFAULT_MODEL
        self.fallback_model = settings.GEMINI_FALLBACK_MODELS[0]

    async def _get_platform_context(self, db: AsyncSession, tenant_id: uuid.UUID | str | None) -> str:
        """Fetches live DB data to inject into the Gemini system prompt"""
        tenant = await db.execute(select(Tenant).where(Tenant.id == tenant_id))
        tenant = tenant.scalars().first()

        user_count = await db.execute(
            select(func.count(User.id)).where(User.tenant_id == tenant_id),
        )
        user_count = user_count.scalar()

        if not tenant:
            return "No tenant context found."

        return f"""
        PLATFORM CONTEXT:
        Organization Name: {tenant.name}
        Total Users: {user_count}
        Subscription Tier: {tenant.plan}
        Active: {tenant.is_active}
        """

    async def _get_owner_system_context(self, db: AsyncSession) -> str:
        """Fetches live DB data for the entire platform (Super Admin context)"""
        # Tenants
        tenants_result = await db.execute(
            select(Tenant).where(Tenant.is_deleted == False).limit(100),
        )
        tenants_list = tenants_result.scalars().all()
        total_tenants = len(tenants_list)
        active_tenants = sum(1 for t in tenants_list if t.is_active)
        total_mrr = sum((float(t.mrr) if t.mrr else 0.0) for t in tenants_list)

        tenants_summary = []
        for t in tenants_list:
            tenants_summary.append(
                f"- {t.name} (Plan: {t.plan}, MRR: ${t.mrr}, Active: {t.is_active})",
            )
        tenants_summary_str = (
            "\n        ".join(tenants_summary)
            if tenants_summary
            else "No organizations found."
        )

        # Users
        users_result = await db.execute(select(func.count(User.id)))
        total_users = users_result.scalar() or 0

        # AI usage as it is recorded for every answered request
        total_ai_requests, total_ai_tokens, total_ai_cost = (
            await db.execute(
                select(
                    func.count(AITokenUsage.id),
                    func.coalesce(func.sum(AITokenUsage.total_tokens), 0),
                    func.coalesce(func.sum(AITokenUsage.cost_usd), 0.0),
                ).where(AITokenUsage.created_at >= utc_now() - timedelta(days=30)),
            )
        ).one()
        providers = [
            name
            for name, key in (("Groq", settings.GROQ_API_KEY), ("Gemini", settings.GEMINI_API_KEY))
            if key
        ]

        # Recent Audit Logs
        from sqlalchemy import desc

        from app.models.audit_log import AuditLog

        logs_result = await db.execute(
            select(
                AuditLog.action,
                AuditLog.status,
                AuditLog.severity,
                AuditLog.created_at,
                AuditLog.module,
            )
            .order_by(desc(AuditLog.created_at))
            .limit(15),
        )
        logs_data = logs_result.all()
        audit_logs_str = (
            "\n        ".join(
                [
                    f"- [{log.created_at.strftime('%Y-%m-%d %H:%M:%S')}] {log.module.upper()}: {log.action} ({log.status}, {log.severity})"
                    for log in logs_data
                ],
            )
            if logs_data
            else "No recent audit logs."
        )

        return f"""
        GLOBAL PLATFORM CONTEXT (OWNER):
        Total Organizations: {total_tenants} ({active_tenants} active)
        Platform Monthly Recurring Revenue (MRR): ${total_mrr:.2f}
        Total Users Across Platform: {total_users}
        
        ORGANIZATION DETAILS:
        {tenants_summary_str}
        
        AI providers that are set up: {', '.join(providers) or 'none'}
        AI in the last 30 days: {total_ai_requests} requests, {total_ai_tokens} tokens, ${total_ai_cost:.2f}
        
        RECENT AUDIT LOGS (Last 15 events):
        {audit_logs_str}
        """

    async def generate_chat_stream(
        self,
        db: AsyncSession,
        tenant_id: uuid.UUID | str | None,  # None for the platform owner
        message: str,
        history: list,
        files: list | None = None,
        is_owner: bool = False,
    ):
        if is_owner:
            context = await self._get_owner_system_context(db)
        else:
            context = await self._get_platform_context(db, tenant_id)

        system_instruction = f"""
        You are the assistant of the owner of Data Insight, a B2B analytics product.
        You can read the numbers below. You cannot change anything.
        
        {context}
        
        Answer professionally, concisely, and use Markdown for all formatting.
        Do not make up fake data. If asked about data not in your context, say you cannot access it right now.
        """

        # Build contents from history
        contents = []
        for h in history:
            role = "user" if h.get("role") == "user" else "model"
            contents.append(
                types.Content(
                    role=role, parts=[types.Part.from_text(text=h.get("content", ""))],
                ),
            )

        parts = []

        # Process uploaded files (omitted for brevity, keep existing logic if needed)
        uploaded_gemini_files = []
        if files and self.client:
            import tempfile

            for file in files:
                content = await file.read()
                if not content:
                    continue
                ext = os.path.splitext(file.filename)[1]
                temp_fd, temp_path = tempfile.mkstemp(suffix=ext)
                with os.fdopen(temp_fd, "wb") as f:
                    f.write(content)
                try:
                    gemini_file = self.client.files.upload(
                        file=temp_path, config={"display_name": file.filename},
                    )
                    uploaded_gemini_files.append(gemini_file)
                    if not gemini_file.uri:
                        raise RuntimeError(f"Gemini did not accept the file {file.filename}.")
                    parts.append(
                        types.Part.from_uri(
                            file_uri=gemini_file.uri,
                            mime_type=gemini_file.mime_type or "application/octet-stream",
                        ),
                    )
                except Exception as e:
                    logger.warning("Could not upload %s to Gemini: %s", file.filename, e)
                finally:
                    os.remove(temp_path)

        parts.append(types.Part.from_text(text=message))
        contents.append(types.Content(role="user", parts=parts))

        # 1) Gemini, trying each configured model in turn
        sent_any = False
        last_error: str | None = None
        if self.client:
            models_to_try = list(dict.fromkeys([self.model_name, *settings.GEMINI_FALLBACK_MODELS]))
            for model in models_to_try:
                try:
                    # google-genai annotates the awaited result as another awaitable; it is the stream
                    response = cast(
                        AsyncIterator[types.GenerateContentResponse],
                        await self.client.aio.models.generate_content_stream(
                            model=model,
                            contents=contents,
                            config=types.GenerateContentConfig(
                                system_instruction=system_instruction, temperature=0.7,
                            ),
                        ),
                    )
                    async for chunk in response:
                        if chunk.text:
                            sent_any = True
                            yield chunk.text
                    if sent_any:
                        return
                    last_error = f"{model} returned an empty answer"
                except Exception as e:
                    if sent_any:
                        # Part of the answer is already on screen; trying again would repeat it.
                        logger.warning("Gemini stream (model=%s) broke mid-answer: %s", model, e)
                        yield "\n\n_The answer was cut off. Please ask again._"
                        return
                    last_error = str(e)
                    logger.warning("Gemini model %s failed: %s", model, e)

        # 2) Gemini is missing or down: answer with the other provider instead
        if uploaded_gemini_files or files:
            note = "_Attached files could not be read right now, so this answer is based on your message only._\n\n"
        else:
            note = ""
        transcript = "".join(
            f"{'User' if h.get('role') == 'user' else 'Assistant'}: {h.get('content', '')}\n"
            for h in history
            if h.get("content")
        )
        prompt = f"{transcript}User: {message}\nAssistant:"
        try:
            from app.services.ai.router import LLMRouter

            first = True
            async for token in LLMRouter().generate_stream(
                prompt=prompt,
                task_type="chat",
                preferred_provider="groq",
                system_instruction=system_instruction,
                temperature=0.4,
                max_tokens=2048,
            ):
                if first and note:
                    yield note
                first = False
                yield token
            if not first:
                return
        except Exception as e:
            logger.warning("Fallback AI provider failed too: %s (Gemini: %s)", e, last_error)

        raise RuntimeError(
            "The AI service is not reachable right now. Please try again in a moment."
            if self.client or settings.GROQ_API_KEY
            else "No AI provider is configured. Add GEMINI_API_KEY or GROQ_API_KEY to the server settings.",
        )


gemini_service = GeminiService()
