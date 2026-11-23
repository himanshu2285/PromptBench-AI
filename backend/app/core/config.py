from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore")

    app_name: str = "PromptBench AI"
    environment: str = "development"
    database_url: str = "sqlite:///./promptbench.db"
    cors_origins: str = "http://localhost:3000"

    # Seeding
    seed_samples: bool = True       # load sample datasets + prompt library on first start
    seed_demo_runs: bool = True     # run simulated demo experiments so the dashboard is not empty

    # Execution
    default_concurrency: int = 4
    request_timeout_s: float = 60.0
    simulator_time_scale: float = 0.02

    # Providers (all optional)
    ollama_base_url: str = "http://localhost:11434"
    ollama_embedding_model: str = "nomic-embed-text"
    gemini_api_key: str | None = None
    gemini_embedding_model: str = "gemini-embedding-001"
    openai_api_key: str | None = None
    openai_base_url: str | None = None
    openai_embedding_model: str = "text-embedding-3-small"
    groq_api_key: str | None = None
    openrouter_api_key: str | None = None
    local_openai_base_url: str = "http://localhost:1234/v1"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
