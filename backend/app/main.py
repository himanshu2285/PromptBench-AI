from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import datasets, experiments, insights, prompts
from app.core.config import get_settings
from app.db import models  # noqa: F401  (register tables)
from app.db.session import Base, SessionLocal, engine
from app.evaluation.metrics import FAILURE_CATEGORIES
from app.services.runner import recover_interrupted
from app.services.seed import seed

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
settings = get_settings()


def _startup() -> None:
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        recover_interrupted(db)
        seed(db, settings)


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Seeding runs demo experiments with asyncio.run(), so it must not run on the server's event loop.
    await asyncio.to_thread(_startup)
    yield


app = FastAPI(title="PromptBench AI", version="1.0.0", lifespan=lifespan,
              description="LLM evaluation and prompt experimentation platform.")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for r in (datasets.router, prompts.router, experiments.router, insights.router):
    app.include_router(r, prefix="/api")


@app.get("/api/health", tags=["meta"])
def health():
    return {"status": "ok", "app": settings.app_name}


@app.get("/api/meta", tags=["meta"])
def meta():
    return {"failure_taxonomy": FAILURE_CATEGORIES,
            "metrics": {
                "correctness": "Agreement with the reference answer (key facts, token F1, similarity, numeric & yes/no checks)",
                "groundedness": "Share of answer claims supported by the source context",
                "relevance": "How directly the answer addresses the question",
                "completeness": "Share of the reference's key facts present in the answer",
                "similarity": "Semantic similarity to the reference (embeddings or TF-IDF fallback)",
                "judge": "LLM-as-a-judge rubric score (optional)",
            }}
