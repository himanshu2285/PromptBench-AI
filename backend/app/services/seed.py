"""First-run seeding: sample datasets, prompt library and (optionally) simulated demo history."""

from __future__ import annotations

import json
import logging
import pathlib
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.datasets import save_dataset
from app.core.config import Settings
from app.db.models import Dataset, Prompt, PromptVersion, utcnow
from app.evaluation.engine import template_variables
from app.schemas import ExperimentCreate, ModelSpec
from app.seed.prompts import PROMPTS
from app.services.runner import create_experiment, execute_experiment

log = logging.getLogger("promptbench.seed")
SEED_DIR = pathlib.Path(__file__).resolve().parents[1] / "seed"
SAMPLES = {"nimbus_docs_qa": "Docs QA", "word_problems": "Word Problem Solver", "ticket_extraction": "Ticket Extractor"}


def seed(db: Session, settings: Settings) -> None:
    if not settings.seed_samples or db.scalar(select(func.count()).select_from(Dataset)):
        return
    log.info("Seeding sample datasets and prompt library")
    datasets: dict[str, Dataset] = {}
    for slug in SAMPLES:
        data = json.loads((SEED_DIR / f"{slug}.json").read_text())
        items = [{"input": i["question"], "context": i.get("context"), "reference": i.get("reference"),
                  "category": i.get("category"), "external_id": i.get("id"), "meta": i.get("metadata") or {}} for i in data["items"]]
        datasets[slug] = save_dataset(db, data["name"], data["description"], items, "json")

    prompts: dict[str, Prompt] = {}
    for spec in PROMPTS:
        p = Prompt(name=spec["name"], description=spec["description"], tags=spec["tags"])
        for n, v in enumerate(spec["versions"], 1):
            p.versions.append(PromptVersion(version=n, template=v["template"], system_prompt=v["system_prompt"],
                                            notes=v["notes"], variables=template_variables(v["template"])))
        db.add(p)
        prompts[spec["name"]] = p
    db.commit()

    if settings.seed_demo_runs:
        seed_demo_history(db, datasets, prompts)


def _versions(p: Prompt) -> list[str]:
    return [v.id for v in sorted(p.versions, key=lambda v: v.version)]


def seed_demo_history(db: Session, datasets: dict[str, Dataset], prompts: dict[str, Prompt]) -> None:
    """Runs real evaluations against the offline simulator, spread over the last week, so every
    dashboard has data on first launch. Everything is tagged and labelled as simulated."""
    log.info("Running simulated demo experiments")
    now = utcnow()
    sims = ["sim-large", "sim-medium", "sim-small"]
    plan = []
    docs, wp, ex = prompts["Docs QA"], prompts["Word Problem Solver"], prompts["Ticket Extractor"]
    for day in range(6, 0, -1):  # nightly regression on the grounded prompt
        temp = [0.0, 0.2, 0.0, 0.4, 0.0, 0.2][6 - day]
        plan.append((now - timedelta(days=day, hours=-2), ExperimentCreate(
            name=f"Nightly regression · Docs QA (simulated) · day -{day}", dataset_id=datasets["nimbus_docs_qa"].id,
            prompt_version_ids=[_versions(docs)[1]], models=[ModelSpec(provider="simulator", model=m, temperature=temp) for m in sims],
            tags=["demo", "simulated", "nightly"])))
    plan.append((now - timedelta(hours=5), ExperimentCreate(
        name="Docs QA · baseline vs grounded prompt (simulated)", dataset_id=datasets["nimbus_docs_qa"].id,
        description="A/B test of the minimal prompt against the grounded prompt with explicit abstention.",
        prompt_version_ids=_versions(docs), models=[ModelSpec(provider="simulator", model=m) for m in ("sim-large", "sim-small")],
        tags=["demo", "simulated", "a/b"])))
    plan.append((now - timedelta(hours=3), ExperimentCreate(
        name="Word problems · direct vs step-by-step (simulated)", dataset_id=datasets["word_problems"].id,
        prompt_version_ids=_versions(wp), models=[ModelSpec(provider="simulator", model=m) for m in ("sim-large", "sim-small")],
        tags=["demo", "simulated", "reasoning"])))
    plan.append((now - timedelta(hours=1), ExperimentCreate(
        name="Ticket extraction · JSON adherence (simulated)", dataset_id=datasets["ticket_extraction"].id,
        prompt_version_ids=_versions(ex), models=[ModelSpec(provider="simulator", model=m) for m in sims],
        tags=["demo", "simulated", "extraction"])))

    for at, body in plan:
        exp = create_experiment(db, body)
        exp.created_at = at
        db.commit()
        execute_experiment(exp.id, time_scale=0.0, at=at)
