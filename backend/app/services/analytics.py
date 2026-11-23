"""Read-side analytics: dashboard KPIs, experiment comparisons and failure analysis."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Dataset, DatasetItem, Experiment, Result, Run
from app.evaluation.metrics import FAILURE_CATEGORIES
from app.evaluation.stats import aggregate, paired_bootstrap, percentile

DIMENSIONS = ("correctness", "groundedness", "relevance", "completeness", "similarity")


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _rows(db: Session, since: datetime, until: datetime, include_simulated: bool) -> list[dict[str, Any]]:
    q = (select(Result.created_at, Result.overall, Result.passed, Result.hallucination, Result.latency_ms,
                Result.prompt_tokens, Result.completion_tokens, Result.cost_usd, Result.scores, Result.failure_category,
                Result.error, Run.provider, Run.model, Run.simulated, DatasetItem.category)
         .join(Run, Run.id == Result.run_id).join(DatasetItem, DatasetItem.id == Result.item_id)
         .where(Result.created_at >= since, Result.created_at < until))
    if not include_simulated:
        q = q.where(Run.simulated.is_(False))
    return [dict(r._mapping) for r in db.execute(q)]


def _pct_change(cur: float | None, prev: float | None) -> float | None:
    if cur is None or prev in (None, 0):
        return None
    return (cur - prev) / abs(prev)


def dashboard(db: Session, days: int = 14, include_simulated: bool = True) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    start, prev_start = now - timedelta(days=days), now - timedelta(days=2 * days)
    cur = _rows(db, start, now + timedelta(minutes=1), include_simulated)
    prev = _rows(db, prev_start, start, include_simulated)
    cs, ps = aggregate(cur), aggregate(prev)

    day_keys = [(start + timedelta(days=i + 1)).date().isoformat() for i in range(days)]
    by_day: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in cur:
        by_day[_aware(r["created_at"]).date().isoformat()].append(r)

    def series(fn) -> list[float | None]:
        return [fn(by_day[d]) if by_day.get(d) else None for d in day_keys]

    def _m(key):
        return lambda rs: float(np.mean([r[key] for r in rs]))

    kpis = {
        "quality": {"value": cs.get("overall"), "delta": _pct_change(cs.get("overall"), ps.get("overall")), "series": series(_m("overall"))},
        "evaluations": {"value": cs["count"], "delta": _pct_change(cs["count"], ps["count"]), "series": series(len)},
        "pass_rate": {"value": cs.get("pass_rate"), "delta": (cs["pass_rate"] - ps["pass_rate"]) if cs["count"] and ps["count"] else None,
                      "series": series(lambda rs: sum(r["passed"] for r in rs) / len(rs))},
        "latency_p95": {"value": cs.get("latency_p95_ms"), "delta": _pct_change(cs.get("latency_p95_ms"), ps.get("latency_p95_ms")),
                        "series": series(lambda rs: percentile([r["latency_ms"] for r in rs if r["latency_ms"]], 95))},
        "tokens": {"value": cs.get("total_tokens", 0), "delta": _pct_change(cs.get("total_tokens"), ps.get("total_tokens")),
                   "series": series(lambda rs: sum((r["prompt_tokens"] or 0) + (r["completion_tokens"] or 0) for r in rs))},
        "cost": {"value": cs.get("cost_usd", 0.0), "delta": _pct_change(cs.get("cost_usd"), ps.get("cost_usd")),
                 "series": series(lambda rs: sum(r["cost_usd"] or 0 for r in rs))},
        "hallucination_rate": {"value": cs.get("hallucination_rate"), "delta": (cs["hallucination_rate"] - ps["hallucination_rate"]) if cs["count"] and ps["count"] else None,
                               "series": series(lambda rs: sum(r["hallucination"] for r in rs) / len(rs))},
    }

    by_model: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in cur:
        by_model[r["model"]].append(r)
    models_sorted = sorted(by_model, key=lambda m: -np.mean([r["overall"] for r in by_model[m]]))
    trend = [{"model": m, "points": [{"date": d, "value": float(np.mean([r["overall"] for r in rs]))}
                                     for d in day_keys if (rs := [r for r in by_day.get(d, []) if r["model"] == m])]}
             for m in models_sorted]

    model_table = []
    for m in models_sorted:
        rows = by_model[m]
        agg = aggregate([{**r, "scores": r["scores"]} for r in rows])
        tokens = agg["total_tokens"]
        model_table.append({
            "model": m, "provider": rows[0]["provider"], "simulated": rows[0]["simulated"], "evaluations": agg["count"],
            "quality": agg["overall"], "pass_rate": agg["pass_rate"], "latency_p95_ms": agg["latency_p95_ms"],
            "hallucination_rate": agg["hallucination_rate"], "cost_usd": agg["cost_usd"],
            "cost_per_1k_tokens": (agg["cost_usd"] / tokens * 1000) if tokens else 0.0,
            "dimensions": {d: agg.get(d) for d in DIMENSIONS},
        })

    categories = Counter(r["category"] or "uncategorised" for r in cur)
    failures = Counter(r["failure_category"] for r in cur if r["failure_category"])

    recent = list(db.scalars(select(Experiment).order_by(Experiment.created_at.desc()).limit(6)))
    return {
        "window_days": days,
        "has_data": bool(cur),
        "simulated_share": (sum(r["simulated"] for r in cur) / len(cur)) if cur else 0.0,
        "kpis": kpis,
        "days": day_keys,
        "trend": trend,
        "categories": [{"category": k, "count": v} for k, v in categories.most_common(10)],
        "failures": [{"category": k, "count": v, "description": FAILURE_CATEGORIES.get(k, "")} for k, v in failures.most_common()],
        "models": model_table,
        "alerts": alerts(db),
        "recent_experiments": [experiment_card(e) for e in recent],
    }


def experiment_card(e: Experiment) -> dict[str, Any]:
    best = max((r for r in e.runs if r.summary.get("overall") is not None), key=lambda r: r.summary["overall"], default=None)
    return {"id": e.id, "name": e.name, "status": e.status, "simulated": e.simulated, "created_at": e.created_at,
            "dataset_name": e.dataset.name if e.dataset else None, "runs": len(e.runs),
            "progress": (e.completed_cases / e.total_cases) if e.total_cases else 0,
            "best_label": best.label if best else None, "best_score": best.summary.get("overall") if best else None}


def alerts(db: Session, limit: int = 8) -> list[dict[str, Any]]:
    """Regression alerts: compare each run with the previous completed run of the same
    prompt template + model on the same dataset."""
    runs = list(db.execute(
        select(Run, Experiment.dataset_id, Experiment.finished_at, Experiment.name)
        .join(Experiment, Experiment.id == Run.experiment_id)
        .where(Run.status == "completed").order_by(Experiment.finished_at)
    ))
    out: list[dict[str, Any]] = []
    last: dict[tuple, dict[str, Any]] = {}
    for run, dataset_id, finished, exp_name in runs:
        s = run.summary or {}
        key = (dataset_id, run.template, run.provider, run.model)
        prev = last.get(key)
        ts = finished or run.finished_at
        if prev and s.get("overall") is not None and prev.get("overall"):
            drop = (prev["overall"] - s["overall"]) / prev["overall"]
            if drop >= 0.05:
                out.append({"level": "critical", "title": f"Quality drop detected for {run.model}",
                            "detail": f"Overall quality decreased by {drop:.1%} on {run.prompt_label}", "at": ts,
                            "experiment_id": run.experiment_id})
            p_now, p_prev = s.get("latency_p95_ms"), prev.get("latency_p95_ms")
            if p_now and p_prev and (p_now - p_prev) / p_prev >= 0.15:
                out.append({"level": "warning", "title": f"Increased latency for {run.model}",
                            "detail": f"P95 latency is {(p_now - p_prev) / p_prev:.0%} higher than the previous run", "at": ts,
                            "experiment_id": run.experiment_id})
        if (s.get("hallucination_rate") or 0) >= 0.2:
            out.append({"level": "warning", "title": f"High hallucination rate · {run.model}",
                        "detail": f"{s['hallucination_rate']:.0%} of answers flagged on {run.prompt_label}", "at": ts,
                        "experiment_id": run.experiment_id})
        last[key] = s
    for e in db.scalars(select(Experiment).where(Experiment.status.in_(["failed", "completed"])).order_by(Experiment.finished_at.desc()).limit(4)):
        if e.status == "failed":
            out.append({"level": "critical", "title": f"Experiment failed: {e.name}", "detail": e.error or "", "at": e.finished_at, "experiment_id": e.id})
        else:
            out.append({"level": "info", "title": "Evaluation run completed", "detail": f"“{e.name}” finished {e.completed_cases} evaluations",
                        "at": e.finished_at, "experiment_id": e.id})
    out = [a for a in out if a["at"] is not None]
    out.sort(key=lambda a: _aware(a["at"]), reverse=True)
    return out[:limit]


def comparison(db: Session, experiment: Experiment) -> dict[str, Any]:
    runs = list(experiment.runs)
    results = list(db.scalars(select(Result).where(Result.run_id.in_([r.id for r in runs]))))
    items = {i.id: i for i in db.scalars(select(DatasetItem).where(DatasetItem.id.in_({r.item_id for r in results})))}
    by_run: dict[str, dict[str, Result]] = defaultdict(dict)
    for res in results:
        by_run[res.run_id][res.item_id] = res

    item_order = [i for i in (experiment.config or {}).get("item_ids", []) if i in items]
    matrix = []
    for iid in item_order:
        it = items[iid]
        cells = {}
        for r in runs:
            res = by_run[r.id].get(iid)
            if res:
                cells[r.id] = {"overall": res.overall, "passed": res.passed, "failure": res.failure_category, "result_id": res.id}
        scores = [c["overall"] for c in cells.values()]
        matrix.append({"item_id": iid, "position": it.position, "input": it.input, "category": it.category, "cells": cells,
                       "spread": (max(scores) - min(scores)) if scores else 0})

    # Per-category breakdown
    cat_scores: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for r in runs:
        for iid, res in by_run[r.id].items():
            cat_scores[items[iid].category or "uncategorised"][r.id].append(res.overall)
    categories = [{"category": c, "scores": {rid: float(np.mean(v)) for rid, v in per.items()}} for c, per in sorted(cat_scores.items())]

    # Pairwise statistics against the first run (the baseline)
    pairwise = []
    if len(runs) > 1:
        base = runs[0]
        for other in runs[1:]:
            common = [i for i in item_order if i in by_run[base.id] and i in by_run[other.id]]
            stats = paired_bootstrap([by_run[base.id][i].overall for i in common], [by_run[other.id][i].overall for i in common])
            pairwise.append({"baseline": base.id, "candidate": other.id, **stats})

    latency = {r.id: [res.latency_ms for res in by_run[r.id].values() if res.latency_ms is not None] for r in runs}
    failures = {r.id: dict(Counter(res.failure_category for res in by_run[r.id].values() if res.failure_category)) for r in runs}
    return {"runs": [{"id": r.id, "label": r.label, "prompt_label": r.prompt_label, "model": r.model, "provider": r.provider,
                      "simulated": r.simulated, "summary": r.summary} for r in runs],
            "matrix": matrix, "categories": categories, "pairwise": pairwise, "latency": latency, "failures": failures}


def compare_runs(db: Session, run_a: Run, run_b: Run) -> dict[str, Any]:
    ra = {r.item_id: r for r in db.scalars(select(Result).where(Result.run_id == run_a.id))}
    rb = {r.item_id: r for r in db.scalars(select(Result).where(Result.run_id == run_b.id))}
    common = [i for i in ra if i in rb]
    items = {i.id: i for i in db.scalars(select(DatasetItem).where(DatasetItem.id.in_(common)))}
    common.sort(key=lambda i: items[i].position)
    rows = [{"item_id": i, "input": items[i].input, "category": items[i].category,
             "a": {"overall": ra[i].overall, "passed": ra[i].passed, "failure": ra[i].failure_category, "output": ra[i].output, "result_id": ra[i].id},
             "b": {"overall": rb[i].overall, "passed": rb[i].passed, "failure": rb[i].failure_category, "output": rb[i].output, "result_id": rb[i].id},
             "delta": rb[i].overall - ra[i].overall} for i in common]
    return {
        "a": {"id": run_a.id, "label": run_a.label, "experiment_id": run_a.experiment_id, "summary": run_a.summary, "simulated": run_a.simulated},
        "b": {"id": run_b.id, "label": run_b.label, "experiment_id": run_b.experiment_id, "summary": run_b.summary, "simulated": run_b.simulated},
        "stats": paired_bootstrap([ra[i].overall for i in common], [rb[i].overall for i in common]),
        "rows": rows,
        "transitions": {
            "fixed": sum(1 for r in rows if not r["a"]["passed"] and r["b"]["passed"]),
            "regressed": sum(1 for r in rows if r["a"]["passed"] and not r["b"]["passed"]),
            "still_failing": sum(1 for r in rows if not r["a"]["passed"] and not r["b"]["passed"]),
            "still_passing": sum(1 for r in rows if r["a"]["passed"] and r["b"]["passed"]),
        },
    }


def failure_analysis(db: Session, experiment_id: str | None = None, category: str | None = None,
                     limit: int = 50, include_simulated: bool = True) -> dict[str, Any]:
    q = (select(Result, Run, DatasetItem, Experiment.name)
         .join(Run, Run.id == Result.run_id).join(DatasetItem, DatasetItem.id == Result.item_id)
         .join(Experiment, Experiment.id == Run.experiment_id).where(Result.failure_category.is_not(None)))
    if experiment_id:
        q = q.where(Run.experiment_id == experiment_id)
    if not include_simulated:
        q = q.where(Run.simulated.is_(False))
    rows = list(db.execute(q.order_by(Result.created_at.desc())))
    total_q = select(Result.id).join(Run, Run.id == Result.run_id)
    if experiment_id:
        total_q = total_q.where(Run.experiment_id == experiment_id)
    if not include_simulated:
        total_q = total_q.where(Run.simulated.is_(False))
    total = len(db.execute(total_q).all())

    by_cat = Counter(r.Result.failure_category for r in rows)
    by_model: dict[str, Counter] = defaultdict(Counter)
    by_dataset_cat: dict[str, Counter] = defaultdict(Counter)
    for r in rows:
        by_model[r.Run.model][r.Result.failure_category] += 1
        by_dataset_cat[r.DatasetItem.category or "uncategorised"][r.Result.failure_category] += 1

    # Test cases that fail across many runs are usually dataset or retrieval problems.
    item_fail: Counter = Counter(r.DatasetItem.id for r in rows)
    hardest = []
    seen_items = {r.DatasetItem.id: r.DatasetItem for r in rows}
    for iid, n in item_fail.most_common(8):
        it = seen_items[iid]
        hardest.append({"item_id": iid, "input": it.input, "category": it.category, "failures": n,
                        "top_failure": Counter(r.Result.failure_category for r in rows if r.DatasetItem.id == iid).most_common(1)[0][0]})

    examples = [{
        "result_id": r.Result.id, "experiment_id": r.Run.experiment_id, "experiment_name": r.name, "run_label": r.Run.label,
        "model": r.Run.model, "simulated": r.Run.simulated, "category": r.Result.failure_category, "input": r.DatasetItem.input,
        "reference": r.DatasetItem.reference, "output": r.Result.output, "error": r.Result.error, "overall": r.Result.overall,
        "reasons": r.Result.failure_reasons, "hallucinations": r.Result.hallucinations, "item_category": r.DatasetItem.category,
    } for r in rows if not category or r.Result.failure_category == category][:limit]

    return {
        "total_results": total,
        "total_failures": len(rows),
        "categories": [{"category": k, "count": v, "description": FAILURE_CATEGORIES.get(k, "")} for k, v in by_cat.most_common()],
        "by_model": [{"model": m, "counts": dict(c)} for m, c in sorted(by_model.items())],
        "by_item_category": [{"category": k, "counts": dict(c)} for k, c in sorted(by_dataset_cat.items())],
        "hardest_cases": hardest,
        "examples": examples,
        "taxonomy": FAILURE_CATEGORIES,
    }


def dataset_stats(db: Session, dataset: Dataset) -> dict[str, Any]:
    items = list(db.scalars(select(DatasetItem).where(DatasetItem.dataset_id == dataset.id)))
    lengths = [len(i.input.split()) for i in items]
    return {
        "categories": dict(Counter(i.category or "uncategorised" for i in items)),
        "avg_input_words": float(np.mean(lengths)) if lengths else 0,
        "with_context": sum(1 for i in items if i.context),
        "with_reference": sum(1 for i in items if i.reference),
        "unanswerable": sum(1 for i in items if (i.meta or {}).get("answerable") is False),
        "experiments": len(db.execute(select(Experiment.id).where(Experiment.dataset_id == dataset.id)).all()),
    }
