from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Dataset, DatasetItem, Experiment
from app.db.session import get_db
from app.schemas import DatasetCreate, DatasetItemOut, DatasetOut
from app.services.analytics import dataset_stats
from app.services.dataset_io import DatasetParseError, parse_dataset

router = APIRouter(prefix="/datasets", tags=["datasets"])
MAX_UPLOAD_BYTES = 10 * 1024 * 1024


def save_dataset(db: Session, name: str, description: str | None, items: list[dict], source_format: str) -> Dataset:
    ds = Dataset(name=name, description=description, source_format=source_format, item_count=len(items),
                 categories=sorted({i["category"] for i in items if i.get("category")}),
                 has_context=any(i.get("context") for i in items), has_reference=any(i.get("reference") for i in items))
    db.add(ds)
    db.flush()
    db.add_all(DatasetItem(dataset_id=ds.id, position=n, external_id=i.get("external_id"), input=i["input"],
                           context=i.get("context"), reference=i.get("reference"), category=i.get("category"),
                           meta=i.get("meta") or {}) for n, i in enumerate(items))
    db.commit()
    db.refresh(ds)
    return ds


async def _read(file: UploadFile) -> bytes:
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is larger than 10 MB")
    return raw


@router.get("", response_model=list[DatasetOut])
def list_datasets(db: Session = Depends(get_db)):
    return db.scalars(select(Dataset).order_by(Dataset.created_at.desc())).all()


@router.post("/preview")
async def preview_upload(file: UploadFile = File(...), mapping: str | None = Form(None)):
    try:
        parsed = parse_dataset(file.filename or "upload.json", await _read(file), json.loads(mapping) if mapping else None)
    except (DatasetParseError, json.JSONDecodeError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {k: parsed[k] for k in ("format", "columns", "mapping", "row_count", "preview")} | {"sample": parsed["items"][:3]}


@router.post("/upload", response_model=DatasetOut, status_code=201)
async def upload_dataset(file: UploadFile = File(...), name: str = Form(...), description: str | None = Form(None),
                         mapping: str | None = Form(None), db: Session = Depends(get_db)):
    try:
        parsed = parse_dataset(file.filename or "upload.json", await _read(file), json.loads(mapping) if mapping else None)
    except (DatasetParseError, json.JSONDecodeError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return save_dataset(db, name, description, parsed["items"], parsed["format"])


@router.post("", response_model=DatasetOut, status_code=201)
def create_dataset(body: DatasetCreate, db: Session = Depends(get_db)):
    return save_dataset(db, body.name, body.description, [i.model_dump() for i in body.items], "api")


@router.get("/{dataset_id}")
def get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.get(Dataset, dataset_id)
    if not ds:
        raise HTTPException(404, "Dataset not found")
    return {**DatasetOut.model_validate(ds).model_dump(), "stats": dataset_stats(db, ds)}


@router.get("/{dataset_id}/items")
def list_items(dataset_id: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=500),
               category: str | None = None, search: str | None = None, db: Session = Depends(get_db)):
    q = select(DatasetItem).where(DatasetItem.dataset_id == dataset_id)
    if category:
        q = q.where(DatasetItem.category == category)
    if search:
        q = q.where(DatasetItem.input.ilike(f"%{search}%"))
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    items = db.scalars(q.order_by(DatasetItem.position).offset(offset).limit(limit)).all()
    return {"total": total, "items": [DatasetItemOut.model_validate(i) for i in items]}


@router.delete("/{dataset_id}", status_code=204)
def delete_dataset(dataset_id: str, db: Session = Depends(get_db)):
    ds = db.get(Dataset, dataset_id)
    if not ds:
        raise HTTPException(404, "Dataset not found")
    if db.scalar(select(func.count()).select_from(Experiment).where(Experiment.dataset_id == dataset_id)):
        raise HTTPException(409, "Dataset is used by experiments. Delete those experiments first.")
    db.delete(ds)
    db.commit()
