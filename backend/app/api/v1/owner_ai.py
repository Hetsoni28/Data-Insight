import json
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db, require_owner
from app.core.config import settings
from app.models.ai_token_usage import AITokenUsage
from app.models.chat import ChatMessage, ChatSession
from app.models.tenant import Tenant
from app.models.user import User
from app.services.ai.router import LLMRouter
from app.services.gemini_service import gemini_service
from app.services.platform_stats import iso, per_day, percent_change, utc_now

router = APIRouter()

PROVIDER_NAMES = {"groq": "Groq", "gemini": "Google Gemini"}


def _totals():
    return (
        func.count(AITokenUsage.id).label("requests"),
        func.coalesce(func.sum(AITokenUsage.total_tokens), 0).label("tokens"),
        func.coalesce(func.sum(AITokenUsage.cost_usd), 0.0).label("cost_usd"),
        func.avg(AITokenUsage.latency_ms).label("avg_latency_ms"),
    )


def _as_numbers(row) -> dict:
    return {
        "requests": int(row.requests or 0),
        "tokens": int(row.tokens or 0),
        "cost_usd": round(float(row.cost_usd or 0), 4),
        "avg_latency_ms": round(row.avg_latency_ms) if row.avg_latency_ms else None,
    }


def _split_model(recorded: str) -> tuple[str, str]:
    """Usage is recorded as "provider:model"."""
    provider, _, model = recorded.partition(":")
    return (provider, model) if model else ("", recorded)


@router.get("/usage")
async def get_ai_usage(
    days: int = Query(30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
):
    """What AI was used for, by whom, and what it cost. Only answered requests are recorded."""
    since = utc_now() - timedelta(days=days)
    in_period = AITokenUsage.created_at >= since

    async def totals(*where) -> dict:
        return _as_numbers((await db.execute(select(*_totals()).where(*where))).one())

    async def grouped(column) -> list:
        return list(
            (
                await db.execute(
                    select(column.label("key"), *_totals())
                    .where(in_period)
                    .group_by(column)
                    .order_by(desc("requests")),
                )
            ).all(),
        )

    current = await totals(in_period)
    before = await totals(
        AITokenUsage.created_at >= since - timedelta(days=days),
        AITokenUsage.created_at < since,
    )
    people, organizations = (
        await db.execute(
            select(
                func.count(func.distinct(AITokenUsage.user_id)),
                func.count(func.distinct(AITokenUsage.tenant_id)),
            ).where(in_period),
        )
    ).one()
    by_organization = (
        await db.execute(
            select(
                Tenant.id, Tenant.name, Tenant.max_ai_tokens_per_month,
                Tenant.current_ai_tokens_used, *_totals(),
            )
            .join(AITokenUsage, AITokenUsage.tenant_id == Tenant.id)
            .where(in_period)
            .group_by(
                Tenant.id, Tenant.name, Tenant.max_ai_tokens_per_month,
                Tenant.current_ai_tokens_used,
            )
            .order_by(desc("requests"))
            .limit(100),
        )
    ).all()

    return {
        "days": days,
        "totals": {**current, "people": people, "organizations": organizations},
        "change": {
            key: percent_change(current[key] or 0, before[key] or 0)
            for key in ("requests", "tokens", "cost_usd", "avg_latency_ms")
        },
        "daily": await per_day(
            db,
            AITokenUsage.created_at,
            days,
            {
                "requests": func.count(AITokenUsage.id),
                "tokens": func.sum(AITokenUsage.total_tokens),
                "cost_usd": func.sum(AITokenUsage.cost_usd),
            },
        ),
        "models": [
            {
                "model": _split_model(row.key)[1],
                "provider": PROVIDER_NAMES.get(_split_model(row.key)[0], _split_model(row.key)[0]),
                **_as_numbers(row),
            }
            for row in await grouped(AITokenUsage.model)
        ],
        "features": [
            {"feature": row.key, **_as_numbers(row)}
            for row in await grouped(AITokenUsage.feature)
        ],
        "organizations": [
            {
                "id": str(row.id),
                "name": row.name,
                "tokens_this_month": row.current_ai_tokens_used,
                "monthly_token_limit": row.max_ai_tokens_per_month,
                **_as_numbers(row),
            }
            for row in by_organization
        ],
    }


@router.get("/activity")
async def get_ai_activity(
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_owner),
):
    """The latest AI requests."""
    rows = (
        await db.execute(
            select(AITokenUsage, Tenant.name, User.full_name, User.email)
            .outerjoin(Tenant, AITokenUsage.tenant_id == Tenant.id)
            .outerjoin(User, AITokenUsage.user_id == User.id)
            .order_by(desc(AITokenUsage.created_at))
            .limit(limit)
            .offset(offset),
        )
    ).all()
    return {
        "total": await db.scalar(select(func.count(AITokenUsage.id))) or 0,
        "data": [
            {
                "id": str(usage.id),
                "organization": organization,
                "user": full_name or email,
                "feature": usage.feature,
                "model": _split_model(usage.model)[1],
                "tokens": usage.total_tokens,
                "cost_usd": round(usage.cost_usd, 5),
                "latency_ms": round(usage.latency_ms),
                "created_at": iso(usage.created_at),
            }
            for usage, organization, full_name, email in rows
        ],
    }


@router.get("/providers")
async def get_ai_providers(
    db: AsyncSession = Depends(get_db), _: User = Depends(require_owner),
):
    """The providers this server really uses: their setup, order of use and usage."""
    llm = LLMRouter()
    since = utc_now() - timedelta(days=30)
    used = {
        row.model: row
        for row in (
            await db.execute(
                select(
                    AITokenUsage.model,
                    *_totals(),
                    func.max(AITokenUsage.created_at).label("last_used_at"),
                )
                .where(AITokenUsage.created_at >= since)
                .group_by(AITokenUsage.model),
            )
        ).all()
    }
    setup = (
        (llm.groq_provider, [settings.GROQ_DEFAULT_MODEL, settings.GROQ_FALLBACK_MODEL]),
        (llm.gemini_provider, [settings.GEMINI_DEFAULT_MODEL, *settings.GEMINI_FALLBACK_MODELS]),
    )
    providers = []
    for provider, configured_models in setup:
        prefix = f"{provider.provider_name}:"
        rows = [row for key, row in used.items() if key.startswith(prefix)]
        names = list(dict.fromkeys(name for name in configured_models if name))
        # Models that were used this month but are no longer in the settings
        names += [n for n in (row.model.removeprefix(prefix) for row in rows) if n not in names]
        models = []
        for name in names:
            row = used.get(prefix + name)
            price = provider.PRICING.get(name)
            models.append(
                {
                    "name": name,
                    "role": (
                        "default" if name == configured_models[0]
                        else "backup" if name in configured_models
                        else "earlier"
                    ),
                    "input_price": price["prompt"] if price else None,
                    "output_price": price["completion"] if price else None,
                    "requests": int(row.requests) if row else 0,
                    "tokens": int(row.tokens) if row else 0,
                    "cost_usd": round(float(row.cost_usd), 4) if row else 0.0,
                    "avg_latency_ms": round(row.avg_latency_ms) if row else None,
                },
            )
        last_used = max((row.last_used_at for row in rows), default=None)
        providers.append(
            {
                "id": provider.provider_name,
                "name": PROVIDER_NAMES[provider.provider_name],
                "configured": provider.is_available(),
                "requests": sum(m["requests"] for m in models),
                "cost_usd": round(sum(m["cost_usd"] for m in models), 4),
                "last_used_at": iso(last_used),
                "models": models,
            },
        )

    def order(task: str) -> list[str]:
        return [PROVIDER_NAMES[p.provider_name] for p in llm._determine_provider_chain(task)]

    return {
        "providers": providers,
        "order": [
            {"work": "Copilot answers, SQL and quick insights", "providers": order("chat")},
            {"work": "Reports and Excel workbooks", "providers": order("report")},
        ],
    }


@router.post("/chat")
async def chat_with_command_center(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    form = await request.form()
    workspace_id = form.get("workspace_id")
    message = form.get("message")
    history = form.get("history", "[]")
    session_id = form.get("session_id")
    files = form.getlist("files")
    if not isinstance(history, str):
        history = "[]"

    if not isinstance(workspace_id, str) or not isinstance(message, str) or not workspace_id or not message:
        raise HTTPException(
            status_code=422, detail="workspace_id and message are required",
        )

    try:
        parsed_history = json.loads(history)
    except Exception:
        parsed_history = []

    # Keep the last 20 well-formed turns only
    history_dicts = [
        {"role": "user" if msg.get("role") == "user" else "assistant", "content": str(msg.get("content", ""))}
        for msg in (parsed_history if isinstance(parsed_history, list) else [])
        if isinstance(msg, dict) and msg.get("content")
    ][-20:]

    file_list = files if files is not None else []

    # Handle DB Session
    if not session_id or session_id == "undefined":
        chat_session = ChatSession(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            title=message[:40] + "..." if len(message) > 40 else message,
        )
        db.add(chat_session)
        await db.commit()
        await db.refresh(chat_session)
        session_uuid = chat_session.id
        session_id_str = str(chat_session.id)
    else:
        # Only continue a chat that belongs to this user
        try:
            session_uuid = uuid.UUID(str(session_id))
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid session_id")
        owned = await db.execute(
            select(ChatSession.id).where(
                ChatSession.id == session_uuid,
                ChatSession.user_id == current_user.id,
            ),
        )
        if owned.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="Chat session not found")
        session_id_str = str(session_uuid)

    # Save User Message
    user_msg = ChatMessage(session_id=session_uuid, role="user", content=message)
    db.add(user_msg)
    await db.commit()

    async def response_generator():
        yield f"data: {json.dumps({'session_id': session_id_str, 'type': 'session'})}\n\n"

        full_response = ""
        try:
            async for chunk in gemini_service.generate_chat_stream(
                db=db,
                tenant_id=current_user.tenant_id,
                message=message,
                history=history_dicts,
                files=file_list,
                is_owner=True,
            ):
                full_response += chunk
                yield f"data: {json.dumps({'chunk': chunk, 'type': 'chunk'})}\n\n"
        except Exception as e:
            # Tell the browser it failed; don't save an error as if it were an answer
            yield f"data: {json.dumps({'type': 'error', 'error': str(e)})}\n\n"
            return

        # Save the answer before saying "done" so a reload right after shows it
        if full_response.strip():
            db.add(ChatMessage(session_id=session_uuid, role="assistant", content=full_response))
            await db.commit()

        yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(response_generator(), media_type="text/event-stream")


@router.get("/chat/sessions")
async def get_chat_sessions(
    db: AsyncSession = Depends(get_db), current_user: User = Depends(require_owner),
):
    stmt = (
        select(ChatSession)
        .where(
            ChatSession.tenant_id == current_user.tenant_id,
            ChatSession.user_id == current_user.id,
        )
        .order_by(desc(ChatSession.updated_at))
        .limit(20)
    )
    result = await db.execute(stmt)
    sessions = result.scalars().all()

    return [
        {
            "id": str(s.id),
            "title": s.title,
            "created_at": s.created_at,
            "updated_at": s.updated_at,
        }
        for s in sessions
    ]


@router.get("/chat/sessions/{session_id}")
async def get_chat_session_messages(
    session_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    # Only the person who had the chat can read it
    session_stmt = select(ChatSession).where(
        ChatSession.id == session_id, ChatSession.user_id == current_user.id,
    )
    result = await db.execute(session_stmt)
    chat_session = result.scalars().first()

    if not chat_session:
        raise HTTPException(status_code=404, detail="Session not found")

    msg_stmt = (
        select(ChatMessage)
        .where(ChatMessage.session_id == session_id)
        .order_by(asc(ChatMessage.created_at))
    )
    msg_result = await db.execute(msg_stmt)
    messages = msg_result.scalars().all()

    return [
        {
            "id": str(m.id),
            "role": m.role,
            "content": m.content,
            "created_at": m.created_at,
        }
        for m in messages
    ]
