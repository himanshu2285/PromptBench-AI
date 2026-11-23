from __future__ import annotations

import time

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import DatasetItem, Prompt, PromptVersion, Run, utcnow
from app.db.session import get_db
from app.evaluation.engine import render_template, template_variables
from app.evaluation.metrics import EvalCase, Evaluator
from app.evaluation.text import LexicalVectorizer
from app.providers import GenerationRequest, get_provider
from app.providers.pricing import estimate_cost
from app.schemas import PlaygroundRequest, PromptCreate, PromptOut, PromptUpdate, PromptVersionIn, PromptVersionOut

router = APIRouter(prefix="/prompts", tags=["prompts"])


def _get(db: Session, prompt_id: str) -> Prompt:
    p = db.get(Prompt, prompt_id)
    if not p:
        raise HTTPException(404, "Prompt not found")
    return p


@router.get("")
def list_prompts(db: Session = Depends(get_db)):
    prompts = db.scalars(select(Prompt).order_by(Prompt.updated_at.desc())).all()
    usage = dict(db.execute(select(PromptVersion.prompt_id, func.count(Run.id))
                            .join(Run, Run.prompt_version_id == PromptVersion.id).group_by(PromptVersion.prompt_id)).all())
    version_to_prompt = {v.id: p.id for p in prompts for v in p.versions}
    best: dict[str, float] = {}
    for run in db.scalars(select(Run).where(Run.status == "completed", Run.prompt_version_id.is_not(None))):
        pid = version_to_prompt.get(run.prompt_version_id)
        score = (run.summary or {}).get("overall")
        if pid and score is not None:
            best[pid] = max(best.get(pid, 0.0), score)
    return [{**PromptOut.model_validate(p).model_dump(), "runs": usage.get(p.id, 0), "best_score": best.get(p.id)} for p in prompts]


@router.post("", response_model=PromptOut, status_code=201)
def create_prompt(body: PromptCreate, db: Session = Depends(get_db)):
    p = Prompt(name=body.name, description=body.description, tags=body.tags)
    p.versions.append(PromptVersion(version=1, template=body.version.template, system_prompt=body.version.system_prompt,
                                    notes=body.version.notes, variables=template_variables(body.version.template)))
    db.add(p)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A prompt with this name already exists") from exc
    db.refresh(p)
    return p


@router.get("/{prompt_id}", response_model=PromptOut)
def get_prompt(prompt_id: str, db: Session = Depends(get_db)):
    return _get(db, prompt_id)


@router.patch("/{prompt_id}", response_model=PromptOut)
def update_prompt(prompt_id: str, body: PromptUpdate, db: Session = Depends(get_db)):
    p = _get(db, prompt_id)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return p


@router.delete("/{prompt_id}", status_code=204)
def delete_prompt(prompt_id: str, db: Session = Depends(get_db)):
    db.delete(_get(db, prompt_id))
    db.commit()


@router.post("/{prompt_id}/versions", response_model=PromptVersionOut, status_code=201)
def add_version(prompt_id: str, body: PromptVersionIn, db: Session = Depends(get_db)):
    p = _get(db, prompt_id)
    latest = max((v.version for v in p.versions), default=0)
    v = PromptVersion(prompt_id=p.id, version=latest + 1, template=body.template, system_prompt=body.system_prompt,
                      notes=body.notes, variables=template_variables(body.template))
    db.add(v)
    p.updated_at = utcnow()
    db.commit()
    db.refresh(v)
    return v


@router.post("/playground")
async def playground(body: PlaygroundRequest, db: Session = Depends(get_db)):
    """Run one prompt against one input. If a dataset item is given, the answer is scored too."""
    item = db.get(DatasetItem, body.item_id) if body.item_id else None
    case = (EvalCase(input=item.input, reference=item.reference, context=item.context, category=item.category, metadata=item.meta or {})
            if item else EvalCase(input=body.variables.get("question") or body.variables.get("input", ""),
                                  context=body.variables.get("context"), metadata=dict(body.variables)))
    prompt = render_template(body.template, case)
    try:
        provider = get_provider(body.provider, get_settings())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    t0 = time.perf_counter()
    out = await provider.generate(GenerationRequest(
        model=body.model, prompt=prompt, system=body.system_prompt, temperature=body.temperature, max_tokens=body.max_tokens,
        hints={"reference": case.reference, "context": case.context, "answerable": case.answerable, "category": case.category}
        if provider.is_simulated else {}))
    evaluation = None
    if item and not out.error:
        ev = Evaluator(LexicalVectorizer().fit([item.input, item.context or "", item.reference or ""]))
        evaluation = ev.evaluate(case, out).to_dict()
    cost, _ = estimate_cost(body.provider, body.model, out.prompt_tokens, out.completion_tokens)
    return {"rendered_prompt": prompt, "output": out.text, "error": out.error, "latency_ms": out.latency_ms or (time.perf_counter() - t0) * 1000,
            "prompt_tokens": out.prompt_tokens, "completion_tokens": out.completion_tokens, "cost_usd": cost,
            "simulated": provider.is_simulated, "evaluation": evaluation}
