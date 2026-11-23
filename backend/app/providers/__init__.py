"""Provider registry. HTTP providers are imported lazily so the simulator and the evaluation
engine work without network dependencies (tests, offline demo)."""

from __future__ import annotations

from typing import Any

from .base import GenerationRequest, Provider, ProviderError
from .simulator import SimulatorProvider

PROVIDER_INFO: dict[str, dict[str, Any]] = {
    "ollama": {"label": "Ollama", "kind": "local", "free": True, "key_env": None,
               "suggested": ["llama3.2", "qwen2.5:7b", "mistral", "gemma2:9b"],
               "docs": "https://ollama.com/library"},
    "gemini": {"label": "Google Gemini", "kind": "api", "free": True, "key_env": "GEMINI_API_KEY",
               "suggested": ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
               "docs": "https://aistudio.google.com/apikey"},
    "groq": {"label": "Groq", "kind": "api", "free": True, "key_env": "GROQ_API_KEY",
             "suggested": ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"],
             "docs": "https://console.groq.com/keys"},
    "openrouter": {"label": "OpenRouter", "kind": "api", "free": True, "key_env": "OPENROUTER_API_KEY",
                   "suggested": ["meta-llama/llama-3.3-70b-instruct:free"],
                   "docs": "https://openrouter.ai/models?max_price=0"},
    "openai": {"label": "OpenAI", "kind": "api", "free": False, "key_env": "OPENAI_API_KEY",
               "suggested": ["gpt-4o-mini", "gpt-4.1-mini"], "docs": "https://platform.openai.com/api-keys"},
    "local_openai": {"label": "OpenAI-compatible (LM Studio / vLLM)", "kind": "local", "free": True, "key_env": None,
                     "suggested": [], "docs": "https://lmstudio.ai/docs/app/api"},
    "simulator": {"label": "Offline simulator", "kind": "simulated", "free": True, "key_env": None,
                  "suggested": ["sim-large", "sim-medium", "sim-small"], "docs": None},
}


def get_provider(name: str, settings: Any | None = None) -> Provider:
    if name == "simulator":
        scale = getattr(settings, "simulator_time_scale", 0.02) if settings is not None else 0.02
        return SimulatorProvider(time_scale=scale)
    if settings is None:
        from app.core.config import get_settings

        settings = get_settings()
    from . import http_providers as hp

    if name == "ollama":
        return hp.OllamaProvider(base_url=settings.ollama_base_url, embedding_model=settings.ollama_embedding_model)
    if name == "gemini":
        return hp.GeminiProvider(api_key=settings.gemini_api_key, embedding_model=settings.gemini_embedding_model)
    if name == "openai":
        return hp.OpenAICompatibleProvider(api_key=settings.openai_api_key, base_url=settings.openai_base_url,
                                           embedding_model=settings.openai_embedding_model)
    if name == "groq":
        return hp.GroqProvider(api_key=settings.groq_api_key)
    if name == "openrouter":
        return hp.OpenRouterProvider(api_key=settings.openrouter_api_key)
    if name == "local_openai":
        return hp.LocalOpenAIProvider(base_url=settings.local_openai_base_url)
    raise ValueError(f"Unknown provider '{name}'. Available: {', '.join(PROVIDER_INFO)}")


__all__ = ["GenerationRequest", "Provider", "ProviderError", "PROVIDER_INFO", "get_provider"]
