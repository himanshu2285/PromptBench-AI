"""Dashboard, cross-run comparison, failure analysis and provider endpoints."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import Experiment, Run
from app.db.session import get_db
from app.providers import PROVIDER_INFO, GenerationRequest, get_provider
from app.schemas import ProviderTest
from app.services import analytics

router = APIRouter(tags=["insights"])


@router.get("/dashboard")
def dashboard(days: int = Query(14, ge=1, le=90), include_simulated: bool = True, db: Session = Depends(get_db)):
    return analytics.dashboard(db, days, include_simulated)


@router.get("/failures")
def failures(experiment_id: str | None = None, category: str | None = None, limit: int = Query(50, le=500),
             include_simulated: bool = True, db: Session = Depends(get_db)):
    return analytics.failure_analysis(db, experiment_id, category, limit, include_simulated)


@router.get("/runs")
def list_runs(dataset_id: str | None = None, db: Session = Depends(get_db)):
    """Completed runs, for picking two to compare (optionally restricted to one dataset)."""
    q = (select(Run, Experiment).join(Experiment, Experiment.id == Run.experiment_id)
         .where(Run.status == "completed").order_by(Experiment.created_at.desc()))
    if dataset_id:
        q = q.where(Experiment.dataset_id == dataset_id)
    return [{"id": r.id, "label": r.label, "model": r.model, "provider": r.provider, "experiment_id": e.id,
             "experiment_name": e.name, "dataset_id": e.dataset_id, "created_at": e.created_at, "simulated": r.simulated,
             "overall": (r.summary or {}).get("overall"), "pass_rate": (r.summary or {}).get("pass_rate")}
            for r, e in db.execute(q).all()]


@router.get("/compare")
def compare(a: str, b: str, db: Session = Depends(get_db)):
    ra, rb = db.get(Run, a), db.get(Run, b)
    if not ra or not rb:
        raise HTTPException(404, "Run not found")
    if ra.experiment.dataset_id != rb.experiment.dataset_id:
        raise HTTPException(422, "Runs must be evaluated on the same dataset to be compared")
    return analytics.compare_runs(db, ra, rb)


async def _status(name: str) -> dict:
    info = PROVIDER_INFO[name]
    settings = get_settings()
    p = get_provider(name, settings)
    status = {"name": name, **info, "configured": p.is_configured(), "reachable": None, "models": [], "error": None,
              "supports_embeddings": p.supports_embeddings}
    if not p.is_configured():
        return status
    try:
        status["models"] = await asyncio.wait_for(p.list_models(), timeout=6)
        status["reachable"] = True
    except Exception as exc:  # unreachable local server, bad key, etc.
        status["reachable"], status["error"] = False, str(exc)[:240]
    return status


@router.get("/providers")
async def providers():
    return await asyncio.gather(*(_status(n) for n in PROVIDER_INFO))


@router.post("/providers/test")
async def test_provider(body: ProviderTest):
    if body.provider not in PROVIDER_INFO:
        raise HTTPException(422, "Unknown provider")
    p = get_provider(body.provider, get_settings())
    out = await p.generate(GenerationRequest(model=body.model, prompt=body.prompt, max_tokens=32,
                                             hints={"reference": "ready"} if p.is_simulated else {}), retries=0)
    return {"ok": not out.error, "output": out.text, "error": out.error, "latency_ms": out.latency_ms,
            "prompt_tokens": out.prompt_tokens, "completion_tokens": out.completion_tokens}
