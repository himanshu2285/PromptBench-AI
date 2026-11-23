"""Creates experiments and executes them in the background, persisting each result as it lands."""

from __future__ import annotations

import asyncio
import logging
import random
import threading
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import Dataset, DatasetItem, Experiment, PromptVersion, Result, Run, utcnow
from app.db.session import SessionLocal
from app.evaluation.engine import EngineOptions, ExperimentEngine, Variant
from app.evaluation.metrics import EvalCase, EvalConfig
from app.evaluation.stats import aggregate
from app.providers import PROVIDER_INFO, get_provider
from app.schemas import ExperimentCreate

log = logging.getLogger("promptbench.runner")

_cancel_requested: set[str] = set()
_lock = threading.Lock()


class ExperimentConfigError(ValueError):
    pass


def request_cancel(experiment_id: str) -> None:
    with _lock:
        _cancel_requested.add(experiment_id)


def _is_cancelled(experiment_id: str) -> bool:
    with _lock:
        return experiment_id in _cancel_requested


def create_experiment(db: Session, body: ExperimentCreate) -> Experiment:
    dataset = db.get(Dataset, body.dataset_id)
    if not dataset:
        raise ExperimentConfigError("Dataset not found")
    versions = {v.id: v for v in db.scalars(select(PromptVersion).where(PromptVersion.id.in_(body.prompt_version_ids)))}
    missing = set(body.prompt_version_ids) - set(versions)
    if missing:
        raise ExperimentConfigError(f"Prompt version(s) not found: {', '.join(sorted(missing))}")
    for m in body.models:
        if m.provider not in PROVIDER_INFO:
            raise ExperimentConfigError(f"Unknown provider '{m.provider}'")
    if body.judge and body.judge.provider not in PROVIDER_INFO:
        raise ExperimentConfigError(f"Unknown judge provider '{body.judge.provider}'")

    item_ids = list(db.scalars(select(DatasetItem.id).where(DatasetItem.dataset_id == dataset.id).order_by(DatasetItem.position)))
    if body.sample_size and body.sample_size < len(item_ids):
        item_ids = sorted(random.Random(42).sample(item_ids, body.sample_size), key=item_ids.index)

    simulated = all(m.provider == "simulator" for m in body.models)
    exp = Experiment(
        name=body.name, description=body.description, dataset_id=dataset.id, tags=body.tags, simulated=simulated,
        total_cases=len(item_ids) * len(body.models) * len(body.prompt_version_ids),
        config={
            "item_ids": item_ids,
            "judge": body.judge.model_dump() if body.judge else None,
            "use_embeddings": body.use_embeddings,
            "embedding_provider": body.embedding_provider,
            "pass_threshold": body.pass_threshold,
            "concurrency": body.concurrency,
            "models": [m.model_dump() for m in body.models],
            "prompt_version_ids": body.prompt_version_ids,
        },
    )
    db.add(exp)
    db.flush()
    pos = 0
    for vid in body.prompt_version_ids:
        v = versions[vid]
        prompt_label = f"{v.prompt.name} v{v.version}"
        for m in body.models:
            temp = f" · t={m.temperature:g}" if m.temperature else ""
            db.add(Run(experiment_id=exp.id, position=pos, prompt_version_id=v.id, prompt_label=prompt_label,
                       template=v.template, system_prompt=v.system_prompt, provider=m.provider, model=m.model,
                       params={"temperature": m.temperature, "max_tokens": m.max_tokens},
                       label=f"{prompt_label} · {m.model}{temp}", simulated=m.provider == "simulator"))
            pos += 1
    db.commit()
    db.refresh(exp)
    return exp


def execute_experiment(experiment_id: str, *, time_scale: float | None = None, at: datetime | None = None) -> None:
    """Run an experiment to completion. Safe to call from a worker thread.

    ``at`` backdates timestamps (used only by the demo seeder to build a history).
    """
    settings = get_settings()
    db = SessionLocal()
    try:
        exp = db.get(Experiment, experiment_id)
        if not exp or exp.status not in ("queued",):
            return
        cfg = exp.config or {}
        item_ids: list[str] = cfg.get("item_ids") or []
        items_by_id = {i.id: i for i in db.scalars(select(DatasetItem).where(DatasetItem.id.in_(item_ids)))}
        items = [items_by_id[i] for i in item_ids if i in items_by_id]
        cases = [EvalCase(input=i.input, reference=i.reference, context=i.context, category=i.category, metadata=i.meta or {})
                 for i in items]

        providers: dict[str, Any] = {}

        def provider(name: str):
            if name not in providers:
                p = get_provider(name, settings)
                if time_scale is not None and hasattr(p, "time_scale"):
                    p.time_scale = time_scale
                providers[name] = p
            return providers[name]

        runs = list(exp.runs)
        variants = [Variant(key=r.id, label=r.label, template=r.template, system_prompt=r.system_prompt,
                            provider=provider(r.provider), model=r.model,
                            temperature=float(r.params.get("temperature", 0.0)), max_tokens=int(r.params.get("max_tokens", 512)))
                    for r in runs]
        judge = cfg.get("judge") or {}
        emb_name = cfg.get("embedding_provider")
        options = EngineOptions(
            concurrency=int(cfg.get("concurrency") or settings.default_concurrency),
            timeout_s=settings.request_timeout_s,
            use_embeddings=bool(cfg.get("use_embeddings") and emb_name),
            embedding_provider=provider(emb_name) if cfg.get("use_embeddings") and emb_name else None,
            judge_provider=provider(judge["provider"]) if judge else None,
            judge_model=judge.get("model") if judge else None,
            eval_config=EvalConfig(pass_threshold=float(cfg.get("pass_threshold", 0.7))),
        )

        now = at or utcnow()
        exp.status, exp.started_at, exp.completed_cases, exp.error = "running", now, 0, None
        for r in runs:
            r.status = "running"
        db.commit()

        engine = ExperimentEngine(cases, variants, options)
        counter = {"n": 0}

        def on_result(variant: Variant, idx: int, res: dict[str, Any]) -> None:
            db.add(Result(
                run_id=variant.key, item_id=items[idx].id, position=idx, rendered_prompt=res["rendered_prompt"],
                output=res["output"], error=res["error"], latency_ms=res["latency_ms"], prompt_tokens=res["prompt_tokens"],
                completion_tokens=res["completion_tokens"], cost_usd=res["cost_usd"], finish_reason=res["finish_reason"],
                scores=res["scores"], overall=res["overall"], passed=res["passed"], hallucination=res["hallucination"],
                failure_category=res["failure_category"], failure_reasons=res["failure_reasons"],
                hallucinations=res["hallucinations"], details={**res["details"], "priced": res["priced"]},
                created_at=(at + timedelta(seconds=counter["n"] * 0.5)) if at else utcnow(),
            ))
            counter["n"] += 1
            if counter["n"] % 5 == 0 or counter["n"] == exp.total_cases:
                db.execute(update(Experiment).where(Experiment.id == exp.id).values(completed_cases=counter["n"]))
                db.commit()

        results = asyncio.run(engine.run(on_result, should_cancel=lambda: _is_cancelled(exp.id)))

        finished = (at + timedelta(seconds=counter["n"] * 0.5 + 1)) if at else utcnow()
        for r in runs:
            r.summary = aggregate(results.get(r.id, []))
            r.status, r.finished_at = ("cancelled" if _is_cancelled(exp.id) else "completed"), finished
        exp.completed_cases = counter["n"]
        exp.status = "cancelled" if _is_cancelled(exp.id) else "completed"
        exp.finished_at = finished
        db.commit()
    except Exception as exc:  # surface the failure on the experiment instead of losing it in a thread
        log.exception("Experiment %s failed", experiment_id)
        db.rollback()
        exp = db.get(Experiment, experiment_id)
        if exp:
            exp.status, exp.error, exp.finished_at = "failed", f"{type(exc).__name__}: {exc}", utcnow()
            for r in exp.runs:
                if r.status == "running":
                    r.status = "failed"
            db.commit()
    finally:
        with _lock:
            _cancel_requested.discard(experiment_id)
        db.close()


def recover_interrupted(db: Session) -> int:
    """Experiments left 'running' by a restart can't resume; mark them failed."""
    stale = list(db.scalars(select(Experiment).where(Experiment.status.in_(["running", "queued"]))))
    for exp in stale:
        exp.status, exp.error, exp.finished_at = "failed", "Interrupted by a server restart", utcnow()
    db.commit()
    return len(stale)
