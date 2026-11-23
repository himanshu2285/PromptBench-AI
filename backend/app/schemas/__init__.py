from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- datasets
class DatasetItemIn(BaseModel):
    input: str = Field(min_length=1)
    context: str | None = None
    reference: str | None = None
    category: str | None = None
    external_id: str | None = None
    meta: dict[str, Any] = Field(default_factory=dict)


class DatasetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    items: list[DatasetItemIn] = Field(min_length=1)


class DatasetOut(ORM):
    id: str
    name: str
    description: str | None
    source_format: str
    item_count: int
    categories: list[str]
    has_context: bool
    has_reference: bool
    created_at: datetime


class DatasetItemOut(ORM):
    id: str
    position: int
    external_id: str | None
    input: str
    context: str | None
    reference: str | None
    category: str | None
    meta: dict[str, Any]


class ColumnMapping(BaseModel):
    input: str | None = None
    context: str | None = None
    reference: str | None = None
    category: str | None = None
    id: str | None = None


# ----------------------------------------------------------------- prompts
class PromptVersionIn(BaseModel):
    template: str = Field(min_length=1)
    system_prompt: str | None = None
    notes: str | None = None


class PromptCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    tags: list[str] = Field(default_factory=list)
    version: PromptVersionIn


class PromptUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    tags: list[str] | None = None


class PromptVersionOut(ORM):
    id: str
    prompt_id: str
    version: int
    template: str
    system_prompt: str | None
    notes: str | None
    variables: list[str]
    created_at: datetime


class PromptOut(ORM):
    id: str
    name: str
    description: str | None
    tags: list[str]
    created_at: datetime
    updated_at: datetime
    versions: list[PromptVersionOut]


class PlaygroundRequest(BaseModel):
    template: str
    system_prompt: str | None = None
    provider: str
    model: str
    temperature: float = Field(0.0, ge=0, le=2)
    max_tokens: int = Field(512, ge=1, le=8192)
    item_id: str | None = None
    variables: dict[str, str] = Field(default_factory=dict)


# ------------------------------------------------------------- experiments
class ModelSpec(BaseModel):
    provider: str
    model: str = Field(min_length=1)
    temperature: float = Field(0.0, ge=0, le=2)
    max_tokens: int = Field(512, ge=1, le=8192)


class JudgeSpec(BaseModel):
    provider: str
    model: str


class ExperimentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    dataset_id: str
    prompt_version_ids: list[str] = Field(min_length=1, max_length=8)
    models: list[ModelSpec] = Field(min_length=1, max_length=8)
    judge: JudgeSpec | None = None
    use_embeddings: bool = False
    embedding_provider: str | None = None
    pass_threshold: float = Field(0.7, ge=0, le=1)
    concurrency: int = Field(4, ge=1, le=32)
    sample_size: int | None = Field(None, ge=1)
    tags: list[str] = Field(default_factory=list)

    @field_validator("models")
    @classmethod
    def _unique_models(cls, v: list[ModelSpec]) -> list[ModelSpec]:
        keys = [(m.provider, m.model, m.temperature) for m in v]
        if len(keys) != len(set(keys)):
            raise ValueError("Duplicate model configuration")
        return v


class RunOut(ORM):
    id: str
    position: int
    prompt_version_id: str | None
    prompt_label: str
    template: str
    system_prompt: str | None
    provider: str
    model: str
    params: dict[str, Any]
    label: str
    status: str
    simulated: bool
    summary: dict[str, Any]
    finished_at: datetime | None


class ExperimentOut(ORM):
    id: str
    name: str
    description: str | None
    dataset_id: str
    dataset_name: str | None = None
    status: str
    config: dict[str, Any]
    tags: list[str]
    simulated: bool
    total_cases: int
    completed_cases: int
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    runs: list[RunOut] = Field(default_factory=list)


class ResultOut(ORM):
    id: str
    run_id: str
    item_id: str
    position: int
    rendered_prompt: str | None
    output: str | None
    error: str | None
    latency_ms: float | None
    prompt_tokens: int | None
    completion_tokens: int | None
    cost_usd: float
    finish_reason: str | None
    scores: dict[str, Any]
    overall: float
    passed: bool
    hallucination: bool
    failure_category: str | None
    failure_reasons: list[str]
    hallucinations: list[dict[str, Any]]
    details: dict[str, Any]


class Page(BaseModel):
    total: int
    items: list[Any]


class ProviderTest(BaseModel):
    provider: str
    model: str
    prompt: str = "Reply with the single word: ready"


Status = Literal["queued", "running", "completed", "failed", "cancelled"]
