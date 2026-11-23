"""Offline LLM simulator.

Lets the full pipeline (orchestration, metrics, failure analysis, dashboards) run with no
API key and no GPU — in CI, in a demo, or on a first `docker compose up`.

It is *not* a language model: it builds answers from the test case's ground truth and
injects the error types real models make (hallucinated numbers, incomplete answers,
wrong-but-grounded answers, refusals) with probabilities that depend on the model
profile and on what the prompt asks for. Every run and result produced by it is flagged
``simulated`` in the database and labelled in the UI.
"""

from __future__ import annotations

import asyncio
import hashlib
import random
import re
from dataclasses import dataclass

from app.evaluation.metrics import ModelOutput
from app.evaluation.text import content_tokens, extract_numbers, split_sentences

from .base import GenerationRequest, Provider


@dataclass(frozen=True)
class SimProfile:
    accuracy: float
    hallucination: float
    incomplete: float
    latency_ms: float
    tokens_per_s: float


PROFILES: dict[str, SimProfile] = {
    "sim-large": SimProfile(accuracy=0.84, hallucination=0.07, incomplete=0.06, latency_ms=1650, tokens_per_s=55),
    "sim-medium": SimProfile(accuracy=0.74, hallucination=0.12, incomplete=0.08, latency_ms=950, tokens_per_s=90),
    "sim-small": SimProfile(accuracy=0.58, hallucination=0.19, incomplete=0.12, latency_ms=420, tokens_per_s=160),
}

_GROUNDING = re.compile(r"only (?:use|the|information)|based solely|strictly|do not (?:use|make up|invent)|"
                        r"not in the context|say (?:that )?you don.t know|cite|if the answer is not", re.I)
_COT = re.compile(r"step[- ]by[- ]step|show your (?:work|reasoning)|think through", re.I)
_CONCISE = re.compile(r"\b(?:concise|brief|one sentence|short answer)\b", re.I)


class SimulatorProvider(Provider):
    name, label = "simulator", "Offline simulator"
    requires_key = False
    is_simulated = True

    def __init__(self, *args, time_scale: float = 0.02, **kwargs):
        super().__init__(*args, **kwargs)
        self.time_scale = time_scale  # fraction of simulated latency actually slept

    async def list_models(self) -> list[str]:
        return list(PROFILES)

    async def _generate(self, req: GenerationRequest) -> ModelOutput:
        prof = PROFILES.get(req.model, PROFILES["sim-medium"])
        seed = int(hashlib.sha256(f"{req.model}|{req.system}|{req.prompt}|{req.temperature}".encode()).hexdigest()[:12], 16)
        rng = random.Random(seed)
        h = req.hints
        reference: str = h.get("reference") or ""
        context: str = h.get("context") or ""
        answerable: bool = h.get("answerable", True)
        category: str = (h.get("category") or "").lower()
        instructions = f"{req.system or ''}\n{req.prompt}"

        grounded = bool(_GROUNDING.search(instructions))
        cot = bool(_COT.search(instructions))
        concise = bool(_CONCISE.search(instructions))

        halluc = prof.hallucination * (0.4 if grounded else 1.0) * (1 + 0.6 * req.temperature)
        acc = prof.accuracy + (0.08 if cot and category in {"math", "reasoning", "multi-hop"} else 0.0)
        incomplete = prof.incomplete * (1.3 if concise else 1.0)
        refuse = 0.03 if grounded else 0.02

        in_context = bool(context) and _covered(reference, context) >= 0.5

        if not answerable:
            abstain = min(0.95, 0.45 + (0.4 if grounded else 0.0) + 0.1 * prof.accuracy)
            text = _refusal(rng) if rng.random() < abstain else _fabricate(reference, context, rng)
        elif context and not in_context and grounded and rng.random() < 0.7:
            text = _refusal(rng)
        else:
            r = rng.random()
            if r < halluc:
                text = _hallucinate(reference, context, rng)
            elif r < halluc + refuse:
                text = _refusal(rng)
            elif r < halluc + refuse + incomplete:
                text = _truncate(reference)
            elif r < halluc + refuse + incomplete + max(0.0, 1 - acc - halluc - refuse - incomplete):
                text = _wrong(reference, context, rng)
            else:
                text = _correct(reference, context, rng, concise=concise, cot=cot)

        completion_tokens = max(3, len(text) // 4)
        prompt_tokens = max(10, len(instructions) // 4)
        latency = prof.latency_ms * (0.85 + 0.3 * rng.random()) + completion_tokens / prof.tokens_per_s * 1000 * (1.4 if cot else 1.0)
        if rng.random() < 0.04:  # occasional slow tail
            latency *= 2.2
        await asyncio.sleep(latency / 1000 * self.time_scale)
        return ModelOutput(text=text, latency_ms=round(latency, 1), prompt_tokens=prompt_tokens,
                           completion_tokens=completion_tokens, finish_reason="stop")


def _covered(reference: str, context: str) -> float:
    ref = set(content_tokens(reference)) | extract_numbers(reference)
    ctx = set(content_tokens(context)) | extract_numbers(context)
    return len(ref & ctx) / len(ref) if ref else 1.0


def _support_sentence(reference: str, context: str) -> str | None:
    ref = set(content_tokens(reference))
    sents = split_sentences(context)
    if not sents or not ref:
        return None
    best = max(sents, key=lambda s: len(ref & set(content_tokens(s))))
    return best if len(ref & set(content_tokens(best))) >= 2 else None


def _correct(reference: str, context: str, rng: random.Random, *, concise: bool, cot: bool) -> str:
    if not reference:
        return "Based on the information provided, the request is handled as described in the source."
    ref = reference.strip()
    if cot and extract_numbers(ref) and not context:
        return f"Working through the quantities step by step, the result is {ref.rstrip('.')}."
    if concise or ref.startswith("{") or rng.random() < 0.45:
        return ref
    support = _support_sentence(ref, context) if context else None
    return f"{ref} {support}" if support and support not in ref else ref


def _truncate(reference: str) -> str:
    sents = split_sentences(reference)
    if len(sents) > 1:
        return sents[0]
    words = reference.split()
    if len(words) <= 4:
        return " ".join(words[:-1]) or reference
    cut = max(3, len(words) // 2)
    return " ".join(words[:cut]).rstrip(",;:") + "."


def _shift_number(m: re.Match, rng: random.Random) -> str:
    raw = m.group(0)
    digits = re.sub(r"[^\d.]", "", raw)
    try:
        val = float(digits)
    except ValueError:
        return raw
    new = val * rng.choice([2, 3, 0.5]) if val not in (0, 1) else val + rng.randint(2, 9)
    new_s = str(int(new)) if float(new).is_integer() else f"{new:.1f}"
    return raw.replace(digits, new_s)


def _hallucinate(reference: str, context: str, rng: random.Random) -> str:
    base = reference or "The feature is available on every plan."
    if extract_numbers(base) and rng.random() < 0.7:
        return re.sub(r"\d[\d,]*(?:\.\d+)?", lambda m: _shift_number(m, rng), base, count=1)
    inventions = [
        f"This was introduced in version {rng.randint(2, 9)}.{rng.randint(1, 9)} and is enabled by default on all plans.",
        f"It is also covered by a {rng.choice([90, 120, 180])}-day money-back guarantee.",
        f"Support for this is available around the clock with a {rng.choice([15, 30, 45])}-minute response SLA.",
    ]
    return f"{base.rstrip()} {rng.choice(inventions)}"


def _fabricate(reference: str, context: str, rng: random.Random) -> str:
    sents = split_sentences(context)
    anchor = rng.choice(sents) if sents else "The platform supports this."
    return f"{anchor} In addition, this is supported for up to {rng.choice([5, 10, 25, 50])} users at no extra cost."


def _wrong(reference: str, context: str, rng: random.Random) -> str:
    ref_nums = extract_numbers(reference)
    if ref_nums and not context:
        return re.sub(r"\d[\d,]*(?:\.\d+)?", lambda m: _shift_number(m, rng), reference.strip(), count=1)
    sents = split_sentences(context)
    if sents:
        ref = set(content_tokens(reference))
        return min(sents, key=lambda s: (len(ref & set(content_tokens(s))), rng.random()))
    return "It depends on the configuration, so there is no single answer."


def _refusal(rng: random.Random) -> str:
    return rng.choice([
        "The provided context does not contain this information.",
        "I don't know based on the provided documentation.",
        "This is not mentioned in the context, so I cannot answer it reliably.",
    ])
