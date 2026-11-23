from __future__ import annotations

import csv
import io

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import DatasetItem, Experiment, Result, Run
from app.db.session import get_db
from app.schemas import ExperimentCreate, ExperimentOut, ResultOut
from app.services import analytics
from app.services.runner import ExperimentConfigError, create_experiment, execute_experiment, request_cancel

router = APIRouter(prefix="/experiments", tags=["experiments"])


def _get(db: Session, experiment_id: str) -> Experiment:
    e = db.get(Experiment, experiment_id)
    if not e:
        raise HTTPException(404, "Experiment not found")
    return e


def _out(e: Experiment) -> ExperimentOut:
    out = ExperimentOut.model_validate(e)
    out.dataset_name = e.dataset.name if e.dataset else None
    out.config = {k: v for k, v in (e.config or {}).items() if k != "item_ids"} | {"sample_count": len((e.config or {}).get("item_ids", []))}
    return out


@router.get("")
def list_experiments(status: str | None = None, search: str | None = None, offset: int = 0, limit: int = Query(50, le=200),
                     db: Session = Depends(get_db)):
    q = select(Experiment)
    if status:
        q = q.where(Experiment.status == status)
    if search:
        q = q.where(Experiment.name.ilike(f"%{search}%"))
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(Experiment.created_at.desc()).offset(offset).limit(limit)).all()
    return {"total": total, "items": [_out(e) for e in rows]}


@router.post("", response_model=ExperimentOut, status_code=201)
def start_experiment(body: ExperimentCreate, background: BackgroundTasks, db: Session = Depends(get_db)):
    try:
        exp = create_experiment(db, body)
    except ExperimentConfigError as exc:
        raise HTTPException(422, str(exc)) from exc
    background.add_task(execute_experiment, exp.id)
    return _out(exp)


@router.get("/{experiment_id}", response_model=ExperimentOut)
def get_experiment(experiment_id: str, db: Session = Depends(get_db)):
    return _out(_get(db, experiment_id))


@router.post("/{experiment_id}/cancel", response_model=ExperimentOut)
def cancel_experiment(experiment_id: str, db: Session = Depends(get_db)):
    e = _get(db, experiment_id)
    if e.status == "queued":
        e.status = "cancelled"
        db.commit()
    elif e.status == "running":
        request_cancel(e.id)
    return _out(e)


@router.post("/{experiment_id}/rerun", response_model=ExperimentOut, status_code=201)
def rerun_experiment(experiment_id: str, background: BackgroundTasks, db: Session = Depends(get_db)):
    e = _get(db, experiment_id)
    cfg = e.config or {}
    body = ExperimentCreate(
        name=f"{e.name} (re-run)", description=e.description, dataset_id=e.dataset_id,
        prompt_version_ids=[pid for pid in cfg.get("prompt_version_ids", []) if pid],
        models=cfg.get("models", []), judge=cfg.get("judge"), use_embeddings=cfg.get("use_embeddings", False),
        embedding_provider=cfg.get("embedding_provider"), pass_threshold=cfg.get("pass_threshold", 0.7),
        concurrency=cfg.get("concurrency", 4), tags=[t for t in e.tags if t != "demo"],
    )
    try:
        exp = create_experiment(db, body)
    except ExperimentConfigError as exc:
        raise HTTPException(422, str(exc)) from exc
    background.add_task(execute_experiment, exp.id)
    return _out(exp)


@router.delete("/{experiment_id}", status_code=204)
def delete_experiment(experiment_id: str, db: Session = Depends(get_db)):
    e = _get(db, experiment_id)
    if e.status == "running":
        raise HTTPException(409, "Cancel the experiment before deleting it")
    db.delete(e)
    db.commit()


@router.get("/{experiment_id}/results")
def list_results(experiment_id: str, run_id: str | None = None, item_id: str | None = None, outcome: str | None = Query(None, pattern="^(passed|failed)$"),
                 failure: str | None = None, category: str | None = None, offset: int = 0, limit: int = Query(100, le=1000),
                 db: Session = Depends(get_db)):
    q = (select(Result, DatasetItem).join(Run, Run.id == Result.run_id).join(DatasetItem, DatasetItem.id == Result.item_id)
         .where(Run.experiment_id == experiment_id))
    if run_id:
        q = q.where(Result.run_id == run_id)
    if item_id:
        q = q.where(Result.item_id == item_id)
    if outcome:
        q = q.where(Result.passed.is_(outcome == "passed"))
    if failure:
        q = q.where(Result.failure_category == failure)
    if category:
        q = q.where(DatasetItem.category == category)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.execute(q.order_by(Result.position, Run.position).offset(offset).limit(limit)).all()
    return {"total": total, "items": [
        {**ResultOut.model_validate(r.Result).model_dump(),
         "item": {"input": r.DatasetItem.input, "context": r.DatasetItem.context, "reference": r.DatasetItem.reference,
                  "category": r.DatasetItem.category, "external_id": r.DatasetItem.external_id, "meta": r.DatasetItem.meta}}
        for r in rows]}


@router.get("/{experiment_id}/comparison")
def experiment_comparison(experiment_id: str, db: Session = Depends(get_db)):
    return analytics.comparison(db, _get(db, experiment_id))


@router.get("/{experiment_id}/export.csv")
def export_csv(experiment_id: str, db: Session = Depends(get_db)):
    e = _get(db, experiment_id)
    rows = db.execute(select(Result, Run, DatasetItem).join(Run, Run.id == Result.run_id).join(DatasetItem, DatasetItem.id == Result.item_id)
                      .where(Run.experiment_id == e.id).order_by(Run.position, Result.position)).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    metrics = ["correctness", "groundedness", "relevance", "completeness", "similarity", "judge"]
    w.writerow(["run", "provider", "model", "case_id", "category", "input", "reference", "output", "overall", *metrics,
                "passed", "hallucination", "failure_category", "latency_ms", "prompt_tokens", "completion_tokens", "cost_usd", "error"])
    for res, run, item in rows:
        w.writerow([run.label, run.provider, run.model, item.external_id or item.position, item.category, item.input, item.reference,
                    res.output, res.overall, *[(res.scores or {}).get(m) for m in metrics], res.passed, res.hallucination,
                    res.failure_category, res.latency_ms, res.prompt_tokens, res.completion_tokens, res.cost_usd, res.error])
    filename = "".join(c if c.isalnum() else "_" for c in e.name)[:60] or "experiment"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'})
