"""Run an experiment from the command line, without the API or database.

Examples
--------
  # Offline (simulator), compare the two Docs QA prompt versions on two model profiles
  python -m scripts.benchmark --dataset app/seed/nimbus_docs_qa.json --prompt "Docs QA" \
      --models simulator:sim-large simulator:sim-small

  # Real models (needs Ollama running / GEMINI_API_KEY set)
  python -m scripts.benchmark --dataset app/seed/nimbus_docs_qa.json --prompt "Docs QA" \
      --models ollama:llama3.2 gemini:gemini-2.5-flash --out results.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from app.evaluation.engine import EngineOptions, ExperimentEngine, Variant  # noqa: E402
from app.evaluation.metrics import EvalCase  # noqa: E402
from app.evaluation.stats import aggregate, paired_bootstrap  # noqa: E402
from app.providers import get_provider  # noqa: E402
from app.seed.prompts import PROMPTS  # noqa: E402


def load_cases(path: str) -> list[EvalCase]:
    data = json.loads(pathlib.Path(path).read_text())
    items = data["items"] if isinstance(data, dict) else data
    return [EvalCase(input=i["question"], reference=i.get("reference"), context=i.get("context"),
                     category=i.get("category"), metadata=i.get("metadata") or {}) for i in items]


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--prompt", required=True, help="Prompt name from app/seed/prompts.py")
    ap.add_argument("--models", nargs="+", default=["simulator:sim-large"], help="provider:model")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--out")
    args = ap.parse_args()

    cases = load_cases(args.dataset)
    prompt = next(p for p in PROMPTS if p["name"] == args.prompt)
    variants = []
    for spec in args.models:
        provider_name, model = spec.split(":", 1)
        provider = get_provider(provider_name) if provider_name == "simulator" else get_provider(provider_name, None)
        for vi, v in enumerate(prompt["versions"], 1):
            variants.append(Variant(key=f"v{vi}|{spec}", label=f"v{vi} · {model}", template=v["template"],
                                    system_prompt=v["system_prompt"], provider=provider, model=model))

    engine = ExperimentEngine(cases, variants, EngineOptions(concurrency=args.concurrency))
    results = await engine.run()

    print(f"\n{'variant':<28}{'overall':>8}{'correct':>9}{'ground':>8}{'relev':>7}{'pass':>7}{'halluc':>8}{'p95 ms':>9}")
    summaries = {}
    for v in variants:
        s = summaries[v.key] = aggregate(results[v.key])
        fmt = lambda x: f"{x:.2f}" if x is not None else "  – "  # noqa: E731
        print(f"{v.label:<28}{fmt(s['overall']):>8}{fmt(s['correctness']):>9}{fmt(s['groundedness']):>8}"
              f"{fmt(s['relevance']):>7}{s['pass_rate']:>7.0%}{s['hallucination_rate']:>8.0%}{s['latency_p95_ms'] or 0:>9.0f}")
        if s["failures"]:
            print(f"{'':<28}failures: {s['failures']}")
    if len(variants) >= 2:
        a, b = variants[0], variants[1]
        bs = paired_bootstrap([r["overall"] for r in results[a.key]], [r["overall"] for r in results[b.key]])
        print(f"\n{b.label} vs {a.label}: Δ={bs['mean_diff']:+.3f}  95% CI [{bs['ci95'][0]:+.3f}, {bs['ci95'][1]:+.3f}]"
              f"  P(better)={bs['prob_b_better']:.2f}  W/T/L={bs['wins']}/{bs['ties']}/{bs['losses']}")
    if args.out:
        pathlib.Path(args.out).write_text(json.dumps({"summaries": summaries, "results": results}, indent=2, default=str))


if __name__ == "__main__":
    asyncio.run(main())
