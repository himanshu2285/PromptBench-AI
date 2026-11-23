"""Experiment engine: renders prompts, calls models concurrently, scores outputs.

Framework-agnostic — the API service persists results through the ``on_result`` callback,
and ``scripts/benchmark.py`` uses the same engine from the command line.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from app.providers import GenerationRequest, Provider
from app.providers.pricing import estimate_cost

from .judge import JUDGE_SYSTEM, build_judge_prompt, parse_judge_response
from .metrics import EvalCase, EvalConfig, Evaluator, ModelOutput
from .text import LexicalVectorizer, cosine_dense

_VAR_RE = re.compile(r"\{\{\s*([a-zA-Z_][\w]*)\s*\}\}")


def template_variables(template: str) -> list[str]:
    seen: list[str] = []
    for v in _VAR_RE.findall(template or ""):
        if v not in seen:
            seen.append(v)
    return seen


def render_template(template: str, case: EvalCase) -> str:
    values: dict[str, Any] = {**case.metadata, "input": case.input, "question": case.input,
                              "context": case.context or "", "category": case.category or ""}
    return _VAR_RE.sub(lambda m: str(values.get(m.group(1), "")), template or "")


@dataclass
class Variant:
    key: str
    label: str
    template: str
    provider: Provider
    model: str
    system_prompt: str | None = None
    temperature: float = 0.0
    max_tokens: int = 512


@dataclass
class EngineOptions:
    concurrency: int = 4
    timeout_s: float = 60.0
    use_embeddings: bool = False
    embedding_provider: Provider | None = None
    judge_provider: Provider | None = None
    judge_model: str | None = None
    eval_config: EvalConfig = field(default_factory=EvalConfig)


ResultCallback = Callable[[Variant, int, dict[str, Any]], Awaitable[None] | None]


class ExperimentEngine:
    def __init__(self, cases: list[EvalCase], variants: list[Variant], options: EngineOptions | None = None):
        self.cases = cases
        self.variants = variants
        self.opts = options or EngineOptions()
        corpus = [c.input for c in cases] + [c.context or "" for c in cases] + [c.reference or "" for c in cases]
        self.evaluator = Evaluator(LexicalVectorizer().fit(corpus), self.opts.eval_config)
        self._ref_embeddings: dict[int, list[float]] = {}
        self._embeddings_disabled = False
        self._semaphores: dict[str, asyncio.Semaphore] = {}

    def _sem(self, provider: Provider) -> asyncio.Semaphore:
        if provider.name not in self._semaphores:
            limit = self.opts.concurrency if provider.name != "ollama" else max(1, min(2, self.opts.concurrency))
            self._semaphores[provider.name] = asyncio.Semaphore(limit)
        return self._semaphores[provider.name]

    async def _semantic(self, idx: int, answer: str) -> float | None:
        emb = self.opts.embedding_provider
        ref = self.cases[idx].reference
        if not (self.opts.use_embeddings and emb and ref and answer) or self._embeddings_disabled:
            return None
        try:
            if idx not in self._ref_embeddings:
                vecs = await emb.embed([ref, answer])
                if not vecs:
                    return None
                self._ref_embeddings[idx] = vecs[0]
                return cosine_dense(vecs[0], vecs[1])
            vecs = await emb.embed([answer])
            return cosine_dense(self._ref_embeddings[idx], vecs[0]) if vecs else None
        except Exception:  # fall back to lexical similarity for the rest of the run
            self._embeddings_disabled = True
            return None

    async def _judge(self, case: EvalCase, answer: str) -> dict[str, Any] | None:
        jp, jm = self.opts.judge_provider, self.opts.judge_model
        if not (jp and jm and answer) or jp.is_simulated:
            return None
        out = await jp.generate(GenerationRequest(model=jm, system=JUDGE_SYSTEM, temperature=0.0, max_tokens=300,
                                                  prompt=build_judge_prompt(case.input, answer, case.context, case.reference),
                                                  timeout_s=self.opts.timeout_s))
        return parse_judge_response(out.text) if not out.error else None

    async def run_case(self, variant: Variant, idx: int, should_cancel: Callable[[], bool] | None = None) -> dict[str, Any] | None:
        case = self.cases[idx]
        prompt = render_template(variant.template, case)
        req = GenerationRequest(
            model=variant.model, prompt=prompt, system=variant.system_prompt, temperature=variant.temperature,
            max_tokens=variant.max_tokens, timeout_s=self.opts.timeout_s,
            hints={"reference": case.reference, "context": case.context, "answerable": case.answerable,
                   "category": case.category} if variant.provider.is_simulated else {},
        )
        async with self._sem(variant.provider):
            if should_cancel and should_cancel():  # checked after queueing, so cancel stops pending calls
                return None
            out: ModelOutput = await variant.provider.generate(req)
        semantic = await self._semantic(idx, out.text) if not out.error else None
        judge = await self._judge(case, out.text) if not out.error else None
        ev = self.evaluator.evaluate(case, out, semantic_similarity=semantic, judge=judge)
        cost, priced = estimate_cost(variant.provider.name, variant.model, out.prompt_tokens, out.completion_tokens)
        return {
            "case_index": idx,
            "rendered_prompt": prompt,
            "output": out.text,
            "error": out.error,
            "latency_ms": round(out.latency_ms, 1) if out.latency_ms else None,
            "prompt_tokens": out.prompt_tokens,
            "completion_tokens": out.completion_tokens,
            "finish_reason": out.finish_reason,
            "cost_usd": cost,
            "priced": priced,
            "simulated": variant.provider.is_simulated,
            **ev.to_dict(),
        }

    async def run(self, on_result: ResultCallback | None = None,
                  should_cancel: Callable[[], bool] | None = None) -> dict[str, list[dict[str, Any]]]:
        results: dict[str, list[dict[str, Any]]] = {v.key: [] for v in self.variants}

        async def worker(variant: Variant, idx: int) -> None:
            res = await self.run_case(variant, idx, should_cancel)
            if res is None:
                return
            results[variant.key].append(res)
            if on_result:
                maybe = on_result(variant, idx, res)
                if asyncio.iscoroutine(maybe):
                    await maybe

        await asyncio.gather(*(worker(v, i) for v in self.variants for i in range(len(self.cases))))
        for v in results.values():
            v.sort(key=lambda r: r["case_index"])
        return results
