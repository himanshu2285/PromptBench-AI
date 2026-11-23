"""Token pricing used for cost estimates (USD per 1M tokens: input, output).

Prices change often — treat these as editable defaults and check each provider's pricing
page. Override or extend at runtime with the PRICING_OVERRIDES env var, e.g.
    PRICING_OVERRIDES='{"gpt-4o-mini": [0.15, 0.60]}'
Local models (Ollama, LM Studio) and the simulator are always $0. Free tiers (Gemini,
Groq, OpenRouter ":free" models) are billed at list price here so you can see what the
same workload would cost on a paid tier.
"""

from __future__ import annotations

import json
import os

DEFAULT_PRICES: dict[str, tuple[float, float]] = {
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1-nano": (0.10, 0.40),
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.5-flash-lite": (0.10, 0.40),
    "gemini-2.0-flash": (0.10, 0.40),
    "llama-3.1-8b-instant": (0.05, 0.08),
    "llama-3.3-70b-versatile": (0.59, 0.79),
}

FREE_PROVIDERS = {"ollama", "local_openai", "simulator"}


def _prices() -> dict[str, tuple[float, float]]:
    prices = dict(DEFAULT_PRICES)
    raw = os.getenv("PRICING_OVERRIDES")
    if raw:
        try:
            prices.update({k: (float(v[0]), float(v[1])) for k, v in json.loads(raw).items()})
        except (ValueError, TypeError, IndexError):
            pass
    return prices


def estimate_cost(provider: str, model: str, prompt_tokens: int | None, completion_tokens: int | None) -> tuple[float, bool]:
    """Return (cost_usd, priced). ``priced`` is False when the model has no known price."""
    if provider in FREE_PROVIDERS or model.endswith(":free"):
        return 0.0, True
    prices = _prices()
    key = model.split("/")[-1]
    match = prices.get(key) or next((p for name, p in sorted(prices.items(), key=lambda kv: -len(kv[0])) if key.startswith(name)), None)
    if not match:
        return 0.0, False
    return ((prompt_tokens or 0) * match[0] + (completion_tokens or 0) * match[1]) / 1_000_000, True
