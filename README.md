# PromptBench AI

**An LLM evaluation and prompt experimentation platform.** PromptBench runs the same dataset through several prompt versions and models, scores every answer, sorts failures by cause, and tells you whether a difference between two runs is statistically real.

Most LLM demos show that a model *can* answer. PromptBench measures *how reliably* it answers, where it fails, and what each improvement costs in latency and tokens.

```
Dataset (CSV/JSON)  ×  Prompt versions  ×  Models
          │
          ▼
  Experiment engine ── async, rate-limited calls to Ollama / Gemini / Groq / OpenRouter / OpenAI
          │
          ▼
  Evaluator ── correctness · groundedness · relevance · completeness · similarity · LLM judge (optional)
          │     hallucination spans · failure classification
          ▼
  PostgreSQL ── runs, per-case results, prompt versions, datasets
          │
          ▼
  Dashboard ── scoreboard · paired bootstrap significance · failure analysis · run-vs-run diff
```

## Features

| Area | What it does |
|---|---|
| **Prompt testing** | Versioned prompt templates with `{{variables}}`, a line diff between versions, and a playground that runs one version on one test case and scores the answer. |
| **Model comparison** | Every prompt version × every model in one experiment. Supports Ollama (local), Gemini, Groq and OpenRouter (all have free options), OpenAI, and any OpenAI-compatible local server. |
| **Metrics** | Correctness, groundedness (factual consistency with the context), answer relevance, completeness, semantic similarity, latency (mean / P50 / P95), tokens, and estimated cost. |
| **Hallucination detection** | Splits each answer into claims and checks each against the source. Unsupported claims, numbers that are not in the source, and polarity contradictions are flagged and underlined in the UI. Unanswerable questions catch models that make up an answer. |
| **Failure analysis** | Each failed case gets one root cause: hallucination, retrieval failure, incomplete answer, incorrect reasoning, unwarranted refusal, off-topic, format violation, empty response, or provider error. |
| **Statistics** | A paired bootstrap (5,000 resamples) over shared test cases gives the mean difference, a 95% CI, P(B better), and win/tie/loss counts, so you don't ship a prompt change that only looks better because of noise. |
| **Datasets** | Upload CSV, JSON or JSONL. Columns are mapped automatically (question / context / reference / category / id) and can be overridden. Extra columns become template variables. |
| **Experiment tracking** | Experiments, runs, rendered prompts, model configs, outputs and scores are stored in PostgreSQL. You can re-run an experiment or export it to CSV. |
| **Dashboard** | KPIs with trends, quality over time per model, model leaderboard, quality-by-dimension radar, regression alerts, a category heatmap, latency box plots, and a case-by-case explorer. |

## Quick start

### Docker (recommended)

```bash
cp .env.example .env          # optional: add GEMINI_API_KEY / GROQ_API_KEY
docker compose up --build
```

- UI: http://localhost:3000
- API docs (Swagger): http://localhost:8000/docs

On first start, PromptBench loads three sample datasets and a prompt library. It also runs a week of **simulated** demo experiments so the dashboard has data. These are clearly labelled *Simulated* everywhere. To start empty, set `SEED_DEMO_RUNS=false`.

### Local development

```bash
# API (Python 3.11+). Uses SQLite unless DATABASE_URL is set.
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000

# UI (Node 20+)
cd frontend
npm install
npm run dev
```

The UI proxies `/api/*` to `BACKEND_URL` (default `http://localhost:8000`).

## Running real experiments for free

| Provider | Cost | Setup |
|---|---|---|
| **Ollama** | Free, runs on your machine | Install [Ollama](https://ollama.com), run `ollama pull llama3.2` and `ollama pull qwen2.5:7b`, then `ollama pull nomic-embed-text` for embedding similarity. With Docker, the backend already points at `host.docker.internal:11434`. |
| **Google Gemini** | Free tier | Create a key at [AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY`. A good choice as the LLM judge. |
| **Groq** | Free tier | Create a key at [console.groq.com](https://console.groq.com/keys) and set `GROQ_API_KEY`. Very low latency for Llama models. |
| **OpenRouter** | Free models | Set `OPENROUTER_API_KEY` and use models ending in `:free`. |
| **OpenAI** | Paid | Set `OPENAI_API_KEY`. |

The **Models** page shows which providers are configured and reachable, lists their models, and has a one-click connection test.

A good first real experiment: **Docs QA v1 vs v2** on the *Nimbus Vault Docs QA* dataset with `ollama:llama3.2` and `gemini:gemini-2.5-flash`, judged by Gemini.

### From the command line

The same engine runs without the API or a database:

```bash
cd backend
python -m scripts.benchmark --dataset app/seed/nimbus_docs_qa.json --prompt "Docs QA" \
    --models ollama:llama3.2 groq:llama-3.1-8b-instant --out results.json
```

## How scoring works

All scores are in [0, 1]. The heuristic metrics are deterministic and need no extra model calls. The LLM judge is optional and blended 50/50 with them.

| Metric | Method |
|---|---|
| **Correctness** | Agreement with the reference: key-term recall (40%), token F1 (20%), similarity (40%). Exact or contained short references score 1. Numbers that are missing or wrong are penalised, and a yes/no answer of the wrong polarity scores 0.1. |
| **Groundedness** | The answer is split into claims. Each claim's support is its term containment in the whole context, combined with its best single-sentence match. A claim is unsupported when support < 0.55, when it contains a number absent from the source, or when it matches a source sentence with opposite negation. Score = supported share, weighted by claim length. |
| **Answer relevance** | Coverage of the question's key terms plus calibrated similarity to the question. A correct answer is always relevant. Refusals are capped at 0.4. |
| **Completeness** | Share of the reference's key terms and numbers present in the answer. |
| **Semantic similarity** | Cosine of embeddings (Ollama, Gemini or OpenAI) when enabled. Otherwise TF-IDF with IDF fitted on the experiment's own corpus, blended with character-trigram overlap. |
| **LLM judge** | Rubric prompt scoring correctness, relevance, groundedness and completeness from 1 to 5. The JSON verdict is parsed robustly. |

**Overall** = weighted mean (correctness 0.35, groundedness 0.25, relevance 0.20, completeness 0.10, similarity 0.10) over the metrics that apply to the case. A case **passes** when overall ≥ the pass threshold (default 0.70), there is no hallucination, and the output was not truncated.

**Limits worth knowing.** The heuristic metrics are lexical. They are fast, free and reproducible, but they can miss paraphrased support or valid reasoning that uses words not in the source. For high-stakes comparisons, turn on the LLM judge and embedding similarity, and read the flagged cases. The case explorer exists so you can check the scorer, not just trust it.

## Dataset format

CSV columns or JSON keys (case-insensitive, first match wins):

| Role | Accepted names |
|---|---|
| input (required) | `question`, `input`, `prompt`, `query`, `instruction` |
| context | `context`, `contexts`, `document`, `passage`, `source` |
| reference | `reference`, `expected`, `expected_output`, `answer`, `ground_truth`, `target` |
| category | `category`, `type`, `topic`, `tag`, `task` |
| id | `id`, `case_id`, `item_id` |

Special metadata:
- `answerable: false` (or category `unanswerable`): the correct behaviour is to abstain, and any substantive answer counts as a hallucination.
- `expected_format: json`: the output must parse as JSON.

See `samples/` for ready-to-upload examples.

## The offline simulator

The `simulator` provider exists so the whole workflow (orchestration, scoring, dashboards, CI tests) runs with no API key and no GPU. **It is not a language model.** It builds answers from each case's ground truth and injects realistic failure modes (altered numbers, invented claims, truncation, wrong-but-grounded answers, refusals). The rates depend on a model profile (`sim-large`, `sim-medium`, `sim-small`) and on what the prompt asks for. For example, grounding instructions reduce hallucination and step-by-step instructions help on reasoning categories.

Every simulated run is flagged in the database and badged in the UI, and the dashboard can exclude simulated runs. Use real providers for any numbers you report.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET/POST` | `/api/datasets`, `/api/datasets/upload`, `/api/datasets/preview` | List, create from JSON, upload a file, preview a column mapping |
| `GET` | `/api/datasets/{id}`, `/api/datasets/{id}/items` | Dataset stats and paginated cases |
| `GET/POST` | `/api/prompts`, `/api/prompts/{id}/versions` | Prompt library and versions |
| `POST` | `/api/prompts/playground` | Run and score one prompt on one case |
| `GET/POST` | `/api/experiments` | List or start experiments (runs in the background) |
| `GET` | `/api/experiments/{id}`, `/results`, `/comparison`, `/export.csv` | Status, per-case results, comparison with statistics, CSV export |
| `POST` | `/api/experiments/{id}/cancel`, `/rerun` | Control |
| `GET` | `/api/compare?a=&b=` | Run-vs-run diff (same dataset) |
| `GET` | `/api/dashboard`, `/api/failures` | Aggregates for the dashboard and failure analysis |
| `GET/POST` | `/api/providers`, `/api/providers/test` | Provider status, model discovery, connection test |

Full schema at `/docs`.

## Project structure

```
backend/
  app/
    evaluation/     text utilities, metrics + failure classifier, LLM judge, statistics, experiment engine
    providers/      Ollama, Gemini, OpenAI-compatible (OpenAI/Groq/OpenRouter/local), simulator, pricing
    services/       experiment runner, analytics, dataset parsing, seeding
    api/            FastAPI routers
    db/             SQLAlchemy models (PostgreSQL / SQLite)
    seed/           sample datasets and prompt library
  scripts/benchmark.py   command-line runner
  tests/            evaluation unit tests + end-to-end API tests
frontend/
  src/app/          Next.js App Router pages: overview, experiments, compare, failures, prompts, datasets, models
  src/components/   UI primitives, Plotly chart wrapper, result viewer
samples/            CSV / JSON files to try the upload flow
docker-compose.yml  Postgres + API + UI (+ optional Ollama profile)
```

## Tests

```bash
cd backend && python -m pytest -q
```

`tests/test_evaluation.py` covers the metrics, hallucination detection, failure classification, judge parsing, statistics and a deterministic engine run. `tests/test_api.py` runs the API end to end against SQLite: upload, run an experiment, compare, export, and check the dashboard.

## Notes

- Cancellation and background execution run in-process. That is fine for a single API instance; for multiple workers, move `execute_experiment` to a queue such as RQ, Celery or Arq.
- Tables are created on startup. Add Alembic before changing the schema of a deployed database.
- Token prices in `providers/pricing.py` are editable defaults. Check each provider's pricing page, or override them with `PRICING_OVERRIDES`.
