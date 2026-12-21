"""A model that never answers must not block the job: the next one is asked."""
import asyncio
from types import SimpleNamespace

import pytest

from app.services.ai import gemini_provider
from app.services.ai.gemini_provider import GeminiProvider


@pytest.mark.asyncio
async def test_a_silent_model_is_skipped(monkeypatch):
    asked = []

    async def generate_content(model, **_kwargs):
        asked.append(model)
        if len(asked) == 1:
            await asyncio.sleep(60)
        return SimpleNamespace(text="answer", usage_metadata=None)

    provider = GeminiProvider(api_key="test")
    provider._client = SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    monkeypatch.setattr(gemini_provider, "ANSWER_TIMEOUT", 0.05)
    monkeypatch.setattr(provider, "_models_to_try", lambda _model: ["first", "second"])

    response = await provider.generate("question")

    assert (response.content, response.model, asked) == ("answer", "second", ["first", "second"])
