"""LLM-as-a-judge: rubric prompt + robust JSON parsing of the verdict."""

from __future__ import annotations

import json
import re
from typing import Any

JUDGE_SYSTEM = (
    "You are a strict, impartial evaluator of AI assistant answers. "
    "Score only what is asked. Do not reward verbosity. Respond with a single JSON object and nothing else."
)

JUDGE_TEMPLATE = """Evaluate the ANSWER to the QUESTION.

QUESTION:
{question}

SOURCE CONTEXT (may be empty):
{context}

REFERENCE ANSWER (may be empty):
{reference}

ANSWER:
{answer}

Score each criterion from 1 (very poor) to 5 (excellent):
- correctness: agreement with the reference answer (if no reference, with the source context)
- relevance: directly addresses the question without padding
- groundedness: every claim is supported by the source context; 5 if no context was given and nothing is invented
- completeness: covers all key points of the reference

Return JSON exactly in this shape:
{{"correctness": <1-5>, "relevance": <1-5>, "groundedness": <1-5>, "completeness": <1-5>, "rationale": "<one sentence>"}}"""


def build_judge_prompt(question: str, answer: str, context: str | None, reference: str | None) -> str:
    def clip(s: str | None, n: int = 6000) -> str:
        s = (s or "").strip() or "(none)"
        return s if len(s) <= n else s[:n] + " …"

    return JUDGE_TEMPLATE.format(question=clip(question, 2000), context=clip(context), reference=clip(reference, 2000), answer=clip(answer))


def parse_judge_response(text: str) -> dict[str, Any] | None:
    if not text:
        return None
    candidates = [text]
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fenced:
        candidates.insert(0, fenced.group(1))
    braces = re.search(r"\{.*\}", text, re.DOTALL)
    if braces:
        candidates.append(braces.group(0))
    for c in candidates:
        try:
            data = json.loads(c)
        except ValueError:
            continue
        if isinstance(data, dict):
            out: dict[str, Any] = {}
            for k in ("correctness", "relevance", "groundedness", "completeness"):
                try:
                    if k in data:
                        out[k] = max(1.0, min(5.0, float(data[k])))
                except (TypeError, ValueError):
                    pass
            if out:
                out["rationale"] = str(data.get("rationale", ""))[:500]
                return out
    return None
