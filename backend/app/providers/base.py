"""Provider abstraction shared by every LLM backend."""

from __future__ import annotations

import asyncio
import random
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from app.evaluation.metrics import ModelOutput


@dataclass
class GenerationRequest:
    model: str
    prompt: str
    system: str | None = None
    temperature: float = 0.0
    max_tokens: int = 512
    timeout_s: float = 60.0
    # Ground-truth hints. Only the offline simulator reads these; real providers never see them.
    hints: dict[str, Any] = field(default_factory=dict)


class ProviderError(RuntimeError):
    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


class Provider(ABC):
    name: str = "base"
    label: str = "Base"
    requires_key: bool = True
    supports_embeddings: bool = False
    is_simulated: bool = False

    def __init__(self, api_key: str | None = None, base_url: str | None = None, embedding_model: str | None = None):
        self.api_key = api_key
        self.base_url = (base_url or "").rstrip("/") or None
        self.embedding_model = embedding_model

    def is_configured(self) -> bool:
        return bool(self.api_key) or not self.requires_key

    @abstractmethod
    async def _generate(self, req: GenerationRequest) -> ModelOutput: ...

    async def list_models(self) -> list[str]:
        return []

    async def embed(self, texts: list[str]) -> list[list[float]] | None:
        return None

    async def generate(self, req: GenerationRequest, *, retries: int = 2) -> ModelOutput:
        """Call the model with timing, timeout and exponential-backoff retries.

        Errors are captured on the returned ``ModelOutput`` rather than raised, so a single
        failing case never aborts an experiment.
        """
        attempt = 0
        while True:
            start = time.perf_counter()
            try:
                out = await asyncio.wait_for(self._generate(req), timeout=req.timeout_s)
                if not out.latency_ms:
                    out.latency_ms = (time.perf_counter() - start) * 1000
                return out
            except asyncio.TimeoutError:
                err, retryable = f"Timed out after {req.timeout_s:.0f}s", True
            except ProviderError as exc:
                err, retryable = str(exc), exc.retryable
            except Exception as exc:  # network errors, malformed payloads
                err, retryable = f"{type(exc).__name__}: {exc}", True
            if not retryable or attempt >= retries:
                return ModelOutput(error=err, latency_ms=(time.perf_counter() - start) * 1000)
            attempt += 1
            await asyncio.sleep(min(8.0, 0.8 * 2**attempt) + random.random() * 0.3)


def raise_for_status(resp: Any, provider: str) -> None:
    if resp.status_code < 400:
        return
    try:
        body = resp.json()
        detail = body.get("error", body)
        if isinstance(detail, dict):
            detail = detail.get("message", detail)
    except ValueError:
        detail = resp.text[:300]
    retryable = resp.status_code in (408, 409, 425, 429) or resp.status_code >= 500
    raise ProviderError(f"{provider} HTTP {resp.status_code}: {detail}", retryable=retryable)
