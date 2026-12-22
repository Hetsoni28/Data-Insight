"""Groq LPU ultra-high-speed LLM provider implementation."""

from __future__ import annotations

import logging
import re
import time
from collections.abc import AsyncIterator
from typing import Any

from groq import AsyncGroq
from groq.types.chat import ChatCompletionMessageParam

from app.core.config import settings
from app.core.exceptions import AIServiceException
from app.services.ai.base import BaseLLMProvider, LLMResponse

logger = logging.getLogger(__name__)


def _strip_thinking_tags(text: str) -> str:
    """Remove <think>...</think> internal reasoning blocks from model output.

    Some reasoning models (e.g. openai/gpt-oss-120b) expose chain-of-thought
    in <think> tags. We strip these before returning to the user.
    """
    # Remove full <think>...</think> blocks (multiline)
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL | re.IGNORECASE)
    # Also strip any orphaned closing tags
    cleaned = re.sub(r"</think>", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"<think>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


class GroqProvider(BaseLLMProvider):
    """Ultra-low latency inference provider powered by Groq LPUs."""

    provider_name: str = "groq"
    default_model: str = "openai/gpt-oss-120b"

    # Pricing per 1M tokens in USD
    PRICING: dict[str, dict[str, float]] = {
        "openai/gpt-oss-120b": {"prompt": 0.59, "completion": 0.79},
        "openai/gpt-oss-20b": {"prompt": 0.59, "completion": 0.79},
        "qwen/qwen3.8-27b": {"prompt": 0.59, "completion": 0.79},
    }

    def __init__(self, api_key: str | None = None):
        self.api_key = api_key or settings.GROQ_API_KEY
        self._client: AsyncGroq | None = None
        if self.api_key:
            try:
                self._client = AsyncGroq(api_key=self.api_key)
            except Exception as e:
                logger.error(f"[GroqProvider] Failed to initialize Groq client: {e}")

    def is_available(self) -> bool:
        return bool(self.api_key and self._client)

    def _get_client(self) -> AsyncGroq:
        if not self._client:
            if not self.api_key:
                raise AIServiceException("GROQ_API_KEY is not configured.")
            self._client = AsyncGroq(api_key=self.api_key)
        return self._client

    async def generate(
        self,
        prompt: str,
        system_instruction: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 4096,
        json_mode: bool = False,
        model: str | None = None,
        quick: bool = False,
    ) -> LLMResponse:
        client = self._get_client()
        target_model = model or settings.GROQ_DEFAULT_MODEL or self.default_model

        messages: list[ChatCompletionMessageParam] = []
        if system_instruction:
            messages.append({"role": "system", "content": system_instruction})
        messages.append({"role": "user", "content": prompt})

        kwargs: dict[str, Any] = {
            "model": target_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if quick and "gpt-oss" in target_model:
            # Short tasks like writing one query need little thinking time
            kwargs["reasoning_effort"] = "low"

        start_time = time.perf_counter()
        try:
            resp = await client.chat.completions.create(**kwargs)
            latency_ms = (time.perf_counter() - start_time) * 1000.0

            raw_content = resp.choices[0].message.content or ""
            content = _strip_thinking_tags(raw_content)
            usage = resp.usage
            prompt_tokens = usage.prompt_tokens if usage else int(len(prompt) / 4)
            completion_tokens = (
                usage.completion_tokens if usage else int(len(content) / 4)
            )
            total_tokens = (
                usage.total_tokens if usage else (prompt_tokens + completion_tokens)
            )

            cost = self.calculate_cost(target_model, prompt_tokens, completion_tokens)

            return LLMResponse(
                content=content,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                total_tokens=total_tokens,
                cost_usd=cost,
                latency_ms=round(latency_ms, 2),
                provider=self.provider_name,
                model=target_model,
            )
        except Exception as e:
            err_str = str(e)
            # On rate limits, retry once with the smaller fallback model
            if (
                "429" in err_str or "rate_limit" in err_str.lower()
            ) and target_model != settings.GROQ_FALLBACK_MODEL:
                logger.warning(
                    f"[GroqProvider] {target_model} rate limited. Falling back to {settings.GROQ_FALLBACK_MODEL}...",
                )
                try:
                    kwargs["model"] = settings.GROQ_FALLBACK_MODEL
                    resp = await client.chat.completions.create(**kwargs)
                    latency_ms = (time.perf_counter() - start_time) * 1000.0
                    raw_content = resp.choices[0].message.content or ""
                    content = _strip_thinking_tags(raw_content)
                    usage = resp.usage
                    prompt_tokens = (
                        usage.prompt_tokens if usage else int(len(prompt) / 4)
                    )
                    completion_tokens = (
                        usage.completion_tokens if usage else int(len(content) / 4)
                    )
                    return LLMResponse(
                        content=content,
                        prompt_tokens=prompt_tokens,
                        completion_tokens=completion_tokens,
                        total_tokens=prompt_tokens + completion_tokens,
                        cost_usd=self.calculate_cost(
                            settings.GROQ_FALLBACK_MODEL, prompt_tokens, completion_tokens,
                        ),
                        latency_ms=round(latency_ms, 2),
                        provider=self.provider_name,
                        model=settings.GROQ_FALLBACK_MODEL,
                    )
                except Exception as fb_err:
                    logger.error(f"[GroqProvider] Fallback model also failed: {fb_err}")

            logger.error(f"[GroqProvider] Generation failed with error: {e}")
            raise AIServiceException(f"Groq generation failed: {e!s}")

    async def generate_stream(
        self,
        prompt: str,
        system_instruction: str | None = None,
        temperature: float = 0.2,
        max_tokens: int = 4096,
        model: str | None = None,
        usage: dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
        client = self._get_client()
        target_model = model or settings.GROQ_DEFAULT_MODEL or self.default_model
        if usage is not None:
            usage["model"] = target_model

        messages: list[ChatCompletionMessageParam] = []
        if system_instruction:
            messages.append({"role": "system", "content": system_instruction})
        messages.append({"role": "user", "content": prompt})

        try:
            stream = await client.chat.completions.create(
                model=target_model,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
                stream=True,
            )
            # Buffer to handle <think> tags that span multiple chunks
            buffer = ""
            inside_think = False
            async for chunk in stream:
                # The last chunk carries the real token counts
                counted = chunk.usage or (chunk.x_groq.usage if chunk.x_groq else None)
                if usage is not None and counted:
                    usage["prompt_tokens"] = counted.prompt_tokens
                    usage["completion_tokens"] = counted.completion_tokens
                if chunk.choices and chunk.choices[0].delta.content:
                    token = chunk.choices[0].delta.content
                    buffer += token

                    # Process buffer to strip think tags
                    while True:
                        if inside_think:
                            end_idx = buffer.find("</think>")
                            if end_idx != -1:
                                # Found closing tag — skip everything up to and including it
                                buffer = buffer[end_idx + len("</think>"):]
                                inside_think = False
                            else:
                                # Still inside think block — discard buffer, wait for more
                                buffer = ""
                                break
                        else:
                            start_idx = buffer.find("<think>")
                            if start_idx != -1:
                                # Yield anything before the think tag
                                if start_idx > 0:
                                    yield buffer[:start_idx]
                                buffer = buffer[start_idx + len("<think>"):]
                                inside_think = True
                            else:
                                # No think tag — safe to yield everything except last few chars
                                # (keep last 8 chars in case a tag boundary spans chunks)
                                safe_len = max(0, len(buffer) - 8)
                                if safe_len > 0:
                                    yield buffer[:safe_len]
                                    buffer = buffer[safe_len:]
                                break

            # Flush remaining buffer
            if buffer and not inside_think:
                cleaned = _strip_thinking_tags(buffer)
                if cleaned:
                    yield cleaned

        except Exception as e:
            logger.error(f"[GroqProvider] Streaming failed: {e}")
            raise AIServiceException(f"Groq streaming failed: {e!s}")
