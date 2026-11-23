"""Aggregation and statistical comparison of evaluation runs."""

from __future__ import annotations

from collections import Counter
from typing import Any, Iterable, Sequence

import numpy as np

METRIC_KEYS = ("overall", "correctness", "groundedness", "relevance", "completeness", "similarity", "judge")


def percentile(values: Sequence[float], q: float) -> float | None:
    vals = [v for v in values if v is not None]
    return float(np.percentile(vals, q)) if vals else None


def mean(values: Iterable[float | None]) -> float | None:
    vals = [v for v in values if v is not None]
    return float(np.mean(vals)) if vals else None


def aggregate(results: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Summarise per-case results (dicts with scores/overall/passed/latency/tokens/cost)."""
    n = len(results)
    if n == 0:
        return {"count": 0}
    latencies = [r.get("latency_ms") for r in results if r.get("latency_ms") is not None and not r.get("error")]
    failures = Counter(r.get("failure_category") for r in results if r.get("failure_category"))
    summary: dict[str, Any] = {
        "count": n,
        "pass_rate": sum(1 for r in results if r.get("passed")) / n,
        "hallucination_rate": sum(1 for r in results if r.get("hallucination")) / n,
        "error_rate": sum(1 for r in results if r.get("error")) / n,
        "latency_mean_ms": mean(latencies),
        "latency_p50_ms": percentile(latencies, 50),
        "latency_p95_ms": percentile(latencies, 95),
        "prompt_tokens": int(sum(r.get("prompt_tokens") or 0 for r in results)),
        "completion_tokens": int(sum(r.get("completion_tokens") or 0 for r in results)),
        "cost_usd": float(sum(r.get("cost_usd") or 0.0 for r in results)),
        "failures": dict(failures.most_common()),
    }
    summary["total_tokens"] = summary["prompt_tokens"] + summary["completion_tokens"]
    for key in METRIC_KEYS:
        vals = [r.get("overall") if key == "overall" else (r.get("scores") or {}).get(key) for r in results]
        summary[key] = mean(vals)
    return summary


def paired_bootstrap(a: Sequence[float], b: Sequence[float], *, iterations: int = 5000, seed: int = 7) -> dict[str, Any]:
    """Paired bootstrap on per-case score differences (b - a).

    Returns the mean difference, a 95% confidence interval and the probability that
    B is better than A. Cases must be aligned (same test case at the same index).
    """
    x, y = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    if len(x) != len(y) or len(x) == 0:
        return {"n": 0}
    diff = y - x
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(diff), size=(iterations, len(diff)))
    boot = diff[idx].mean(axis=1)
    lo, hi = np.percentile(boot, [2.5, 97.5])
    wins = int((diff > 0.02).sum())
    losses = int((diff < -0.02).sum())
    return {
        "n": int(len(diff)),
        "mean_diff": float(diff.mean()),
        "ci95": [float(lo), float(hi)],
        "prob_b_better": float((boot > 0).mean()),
        "significant": bool(lo > 0 or hi < 0),
        "wins": wins,
        "losses": losses,
        "ties": int(len(diff) - wins - losses),
    }
