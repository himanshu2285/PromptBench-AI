"""HTTP providers: Ollama (local), Google Gemini, and OpenAI-compatible APIs
(OpenAI, Groq, OpenRouter, LM Studio / vLLM)."""

from __future__ import annotations

from typing import Any

import httpx

from app.evaluation.metrics import ModelOutput

from .base import GenerationRequest, Provider, ProviderError, raise_for_status

_TIMEOUT = httpx.Timeout(120.0, connect=10.0)


class OllamaProvider(Provider):
    name, label = "ollama", "Ollama (local)"
    requires_key = False
    supports_embeddings = True

    def __init__(self, api_key: str | None = None, base_url: str | None = None, embedding_model: str | None = None):
        super().__init__(api_key, base_url or "http://localhost:11434", embedding_model or "nomic-embed-text")

    async def _generate(self, req: GenerationRequest) -> ModelOutput:
        messages = ([{"role": "system", "content": req.system}] if req.system else []) + [{"role": "user", "content": req.prompt}]
        payload = {"model": req.model, "messages": messages, "stream": False,
                   "options": {"temperature": req.temperature, "num_predict": req.max_tokens}}
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/api/chat", json=payload)
        raise_for_status(resp, "Ollama")
        data = resp.json()
        return ModelOutput(
            text=(data.get("message") or {}).get("content", ""),
            prompt_tokens=data.get("prompt_eval_count"),
            completion_tokens=data.get("eval_count"),
            finish_reason=data.get("done_reason"),
        )

    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0)) as client:
            resp = await client.get(f"{self.base_url}/api/tags")
        raise_for_status(resp, "Ollama")
        return sorted(m["name"] for m in resp.json().get("models", []))

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/api/embed", json={"model": self.embedding_model, "input": texts})
        raise_for_status(resp, "Ollama")
        return resp.json().get("embeddings")


class GeminiProvider(Provider):
    name, label = "gemini", "Google Gemini"
    supports_embeddings = True

    def __init__(self, api_key: str | None = None, base_url: str | None = None, embedding_model: str | None = None):
        super().__init__(api_key, base_url or "https://generativelanguage.googleapis.com/v1beta",
                         embedding_model or "gemini-embedding-001")

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise ProviderError("GEMINI_API_KEY is not set")
        return {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

    async def _generate(self, req: GenerationRequest) -> ModelOutput:
        payload: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": req.prompt}]}],
            "generationConfig": {"temperature": req.temperature, "maxOutputTokens": req.max_tokens},
        }
        if req.system:
            payload["systemInstruction"] = {"parts": [{"text": req.system}]}
        if "2.5-flash" in req.model:
            # Thinking tokens count against maxOutputTokens; disable them so answers are not truncated.
            payload["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
        model = req.model if req.model.startswith("models/") else f"models/{req.model}"
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/{model}:generateContent", headers=self._headers(), json=payload)
        raise_for_status(resp, "Gemini")
        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            reason = (data.get("promptFeedback") or {}).get("blockReason", "no candidates returned")
            raise ProviderError(f"Gemini returned no output ({reason})")
        cand = candidates[0]
        text = "".join(p.get("text", "") for p in (cand.get("content") or {}).get("parts", []) if not p.get("thought"))
        usage = data.get("usageMetadata") or {}
        return ModelOutput(text=text, prompt_tokens=usage.get("promptTokenCount"),
                           completion_tokens=usage.get("candidatesTokenCount"), finish_reason=cand.get("finishReason"))

    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
            resp = await client.get(f"{self.base_url}/models", headers=self._headers(), params={"pageSize": 200})
        raise_for_status(resp, "Gemini")
        return sorted(m["name"].removeprefix("models/") for m in resp.json().get("models", [])
                      if "generateContent" in m.get("supportedGenerationMethods", []))

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        model = f"models/{self.embedding_model.removeprefix('models/')}"
        payload = {"requests": [{"model": model, "content": {"parts": [{"text": t}]}} for t in texts]}
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/{model}:batchEmbedContents", headers=self._headers(), json=payload)
        raise_for_status(resp, "Gemini")
        return [e["values"] for e in resp.json().get("embeddings", [])]


class OpenAICompatibleProvider(Provider):
    """OpenAI Chat Completions wire format. Used for OpenAI, Groq, OpenRouter and local servers."""

    name, label = "openai", "OpenAI"
    default_base_url = "https://api.openai.com/v1"
    max_tokens_field = "max_completion_tokens"
    supports_embeddings = True
    default_embedding_model = "text-embedding-3-small"

    def __init__(self, api_key: str | None = None, base_url: str | None = None, embedding_model: str | None = None):
        super().__init__(api_key, base_url or self.default_base_url, embedding_model or self.default_embedding_model)

    def _headers(self) -> dict[str, str]:
        if self.requires_key and not self.api_key:
            raise ProviderError(f"API key for {self.label} is not set")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    async def _generate(self, req: GenerationRequest) -> ModelOutput:
        messages = ([{"role": "system", "content": req.system}] if req.system else []) + [{"role": "user", "content": req.prompt}]
        payload: dict[str, Any] = {"model": req.model, "messages": messages, self.max_tokens_field: req.max_tokens}
        if not _is_reasoning_model(req.model):
            payload["temperature"] = req.temperature
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/chat/completions", headers=self._headers(), json=payload)
        raise_for_status(resp, self.label)
        data = resp.json()
        choice = (data.get("choices") or [{}])[0]
        usage = data.get("usage") or {}
        return ModelOutput(text=(choice.get("message") or {}).get("content") or "",
                           prompt_tokens=usage.get("prompt_tokens"), completion_tokens=usage.get("completion_tokens"),
                           finish_reason=choice.get("finish_reason"))

    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
            resp = await client.get(f"{self.base_url}/models", headers=self._headers())
        raise_for_status(resp, self.label)
        return sorted(m["id"] for m in resp.json().get("data", []))

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        if not self.supports_embeddings:
            return None
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(f"{self.base_url}/embeddings", headers=self._headers(),
                                     json={"model": self.embedding_model, "input": texts})
        raise_for_status(resp, self.label)
        return [d["embedding"] for d in sorted(resp.json()["data"], key=lambda d: d["index"])]


class GroqProvider(OpenAICompatibleProvider):
    name, label = "groq", "Groq"
    default_base_url = "https://api.groq.com/openai/v1"
    max_tokens_field = "max_tokens"
    supports_embeddings = False


class OpenRouterProvider(OpenAICompatibleProvider):
    name, label = "openrouter", "OpenRouter"
    default_base_url = "https://openrouter.ai/api/v1"
    max_tokens_field = "max_tokens"
    supports_embeddings = False


class LocalOpenAIProvider(OpenAICompatibleProvider):
    """LM Studio, vLLM, llama.cpp server, etc."""

    name, label = "local_openai", "OpenAI-compatible (local)"
    default_base_url = "http://localhost:1234/v1"
    max_tokens_field = "max_tokens"
    requires_key = False
    supports_embeddings = False


def _is_reasoning_model(model: str) -> bool:
    m = model.lower()
    return m.startswith(("o1", "o3", "o4")) or m.startswith("gpt-5")
