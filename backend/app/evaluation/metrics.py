"""Reference-based and reference-free evaluation metrics.

Metrics (all in [0, 1], higher is better):

* ``correctness``   – agreement with the reference answer (key-term recall, token F1,
                      similarity, numeric and yes/no polarity checks).
* ``completeness``  – share of the reference's key terms / numbers covered by the answer.
* ``similarity``    – semantic similarity to the reference (embeddings when configured,
                      otherwise corpus-fitted TF-IDF + char-trigram similarity).
* ``relevance``     – how directly the answer addresses the question.
* ``groundedness``  – share of the answer's claims supported by the source context
                      (factual consistency). Unsupported / contradicting claims are
                      returned as hallucination spans.

The evaluator then classifies failures (hallucination, retrieval failure, incomplete answer,
incorrect reasoning, ...) so a run can be analysed beyond a single aggregate number.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from typing import Any

from .text import (
    QUESTION_WORDS,
    LexicalVectorizer,
    content_tokens,
    extract_numbers,
    has_negation,
    normalize,
    split_sentences,
    words,
)

FAILURE_CATEGORIES: dict[str, str] = {
    "hallucination": "Claims that contradict or are not supported by the source material",
    "retrieval_failure": "The supplied context did not contain the information needed",
    "incomplete_answer": "Partially correct, but key facts from the reference are missing",
    "incorrect_reasoning": "Grounded in the source, but reaches the wrong conclusion",
    "unwarranted_refusal": "Declined to answer although the context contained the answer",
    "off_topic": "Does not address the question that was asked",
    "format_violation": "Output does not follow the required format",
    "empty_response": "The model returned no content",
    "provider_error": "The API call failed or timed out",
}

DEFAULT_WEIGHTS: dict[str, float] = {
    "correctness": 0.35,
    "groundedness": 0.25,
    "relevance": 0.20,
    "completeness": 0.10,
    "similarity": 0.10,
}

_REFUSAL_RE = re.compile(
    r"\b(i (?:do not|don't|cannot|can't) (?:know|find|answer|determine)|"
    r"not (?:mentioned|provided|specified|stated|available|included|covered|contained) in the "
    r"(?:context|document|documentation|text|passage|source|information)|"
    r"(?:context|document|passage|source)s? (?:does|do) not (?:contain|mention|include|specify|say|provide)|"
    r"no (?:relevant )?information (?:about|on|regarding)|insufficient (?:information|context)|"
    r"unable to (?:answer|determine|find)|cannot be determined|not enough information)\b",
    re.IGNORECASE,
)
_POLAR_RE = re.compile(r"^\W*(yes|no)\b", re.IGNORECASE)


@dataclass
class EvalCase:
    input: str
    reference: str | None = None
    context: str | None = None
    category: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def answerable(self) -> bool:
        return bool(self.metadata.get("answerable", True))

    @property
    def expected_format(self) -> str | None:
        fmt = self.metadata.get("expected_format")
        return str(fmt).lower() if fmt else None


@dataclass
class ModelOutput:
    text: str = ""
    latency_ms: float = 0.0
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    finish_reason: str | None = None
    error: str | None = None


@dataclass
class EvalConfig:
    pass_threshold: float = 0.70
    groundedness_threshold: float = 0.60
    claim_support_threshold: float = 0.55
    weights: dict[str, float] = field(default_factory=lambda: dict(DEFAULT_WEIGHTS))
    judge_weight: float = 0.5


@dataclass
class Hallucination:
    text: str
    reason: str
    support: float


@dataclass
class EvalResult:
    scores: dict[str, float | None]
    overall: float
    passed: bool
    hallucination: bool
    failure_category: str | None
    failure_reasons: list[str]
    hallucinations: list[Hallucination]
    details: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["hallucinations"] = [asdict(h) for h in self.hallucinations]
        return d


def is_refusal(text: str) -> bool:
    return bool(_REFUSAL_RE.search(text or ""))


def polarity(text: str | None) -> str | None:
    m = _POLAR_RE.match(text or "")
    return m.group(1).lower() if m else None


def token_f1(prediction: str, reference: str) -> float:
    pred, ref = content_tokens(prediction), content_tokens(reference)
    if not pred or not ref:
        return 0.0
    common: dict[str, int] = {}
    ref_counts: dict[str, int] = {}
    for t in ref:
        ref_counts[t] = ref_counts.get(t, 0) + 1
    overlap = 0
    for t in pred:
        if ref_counts.get(t, 0) > common.get(t, 0):
            common[t] = common.get(t, 0) + 1
            overlap += 1
    if overlap == 0:
        return 0.0
    precision, recall = overlap / len(pred), overlap / len(ref)
    return 2 * precision * recall / (precision + recall)


def key_terms(text: str | None) -> set[str]:
    return set(content_tokens(text)) | extract_numbers(text)


def coverage(required: set[str], text: str | None) -> float:
    if not required:
        return 1.0
    have = key_terms(text)
    return len(required & have) / len(required)


def _clip(x: float) -> float:
    return float(max(0.0, min(1.0, x)))


class Evaluator:
    """Scores a single model output for a single test case."""

    def __init__(self, vectorizer: LexicalVectorizer | None = None, config: EvalConfig | None = None):
        self.vec = vectorizer or LexicalVectorizer()
        self.config = config or EvalConfig()

    # ------------------------------------------------------------------ metrics
    def similarity(self, answer: str, reference: str, semantic: float | None = None) -> float:
        if semantic is not None:
            return _clip(semantic)
        return self.vec.similarity(answer, reference)

    def completeness(self, answer: str, reference: str) -> float:
        return coverage(key_terms(reference), answer)

    def correctness(self, answer: str, reference: str, sim: float) -> tuple[float, list[str]]:
        notes: list[str] = []
        n_ans, n_ref = normalize(answer), normalize(reference)
        ref_pol, ans_pol = polarity(reference), polarity(answer)
        if ref_pol:
            if ans_pol is None:
                ans_pol = "no" if has_negation(answer[:120]) else ("yes" if answer else None)
            if ans_pol != ref_pol:
                notes.append(f"Expected '{ref_pol}', answer implies '{ans_pol or 'unclear'}'")
                return 0.1, notes
        if n_ref and (n_ans == n_ref or (len(words(reference)) <= 12 and n_ref.rstrip(".") in n_ans)):
            return 1.0, notes
        comp = self.completeness(answer, reference)
        score = 0.4 * comp + 0.2 * token_f1(answer, reference) + 0.4 * sim
        ref_nums, ans_nums = extract_numbers(reference), extract_numbers(answer)
        missing, extra = ref_nums - ans_nums, ans_nums - ref_nums
        if missing:
            frac = len(missing) / len(ref_nums)
            if extra:
                notes.append(f"Numeric mismatch: expected {sorted(missing)}, got {sorted(extra)}")
                score *= 1 - 0.6 * frac
            else:
                notes.append(f"Missing expected value(s) {sorted(missing)}")
                score *= 1 - 0.3 * frac
        return _clip(score), notes

    def relevance(self, question: str, answer: str) -> float:
        q_terms = set(content_tokens(question, drop=QUESTION_WORDS))
        cov = len(q_terms & key_terms(answer)) / len(q_terms) if q_terms else 0.5
        sim_cal = min(1.0, self.vec.similarity(question, answer) / 0.35)
        return _clip(0.55 * cov + 0.45 * sim_cal)

    def groundedness(self, answer: str, context: str, question: str = "") -> tuple[float, list[Hallucination]]:
        ctx_sents = split_sentences(context) or [context]
        ctx_terms = key_terms(context) | key_terms(question)  # restating the question is not a hallucination
        ctx_numbers = extract_numbers(context) | extract_numbers(question)
        ctx_sent_terms = [key_terms(s) for s in ctx_sents]

        claims = [c for c in split_sentences(answer) if len(content_tokens(c)) >= 3 or extract_numbers(c)]
        if not claims:
            claims = [answer] if content_tokens(answer) else []
        if not claims:
            return 1.0, []

        total_weight = supported_weight = 0.0
        hallucinations: list[Hallucination] = []
        for claim in claims:
            toks = key_terms(claim)
            weight = max(1, len(toks))
            total_weight += weight
            contain_all = len(toks & ctx_terms) / len(toks) if toks else 0.0
            per_sent = [len(toks & st) / len(toks) if toks else 0.0 for st in ctx_sent_terms]
            best_idx = max(range(len(per_sent)), key=per_sent.__getitem__)
            best_sim = max(self.vec.similarity(claim, s) for s in ctx_sents)
            support = 0.6 * contain_all + 0.4 * max(per_sent[best_idx], best_sim)

            unknown_numbers = sorted(extract_numbers(claim) - ctx_numbers)
            claim_body = re.sub(r"^\W*(?:yes|no)\b[,.!:;]?\s*", "", claim, flags=re.IGNORECASE)
            contradiction = (len(toks) >= 4 and per_sent[best_idx] >= 0.6
                             and has_negation(claim_body) != has_negation(ctx_sents[best_idx]))

            if unknown_numbers:
                hallucinations.append(Hallucination(claim, f"Value(s) {', '.join(unknown_numbers)} not found in source", round(support, 3)))
            elif contradiction:
                hallucinations.append(Hallucination(claim, "Contradicts the source (opposite polarity)", round(support, 3)))
            elif support < self.config.claim_support_threshold:
                hallucinations.append(Hallucination(claim, "Claim not supported by the source", round(support, 3)))
            else:
                supported_weight += weight
        return _clip(supported_weight / total_weight if total_weight else 1.0), hallucinations

    # ---------------------------------------------------------------- evaluate
    def evaluate(
        self,
        case: EvalCase,
        output: ModelOutput,
        *,
        semantic_similarity: float | None = None,
        judge: dict[str, Any] | None = None,
    ) -> EvalResult:
        answer = (output.text or "").strip()
        scores: dict[str, float | None] = {k: None for k in DEFAULT_WEIGHTS}
        reasons: list[str] = []
        details: dict[str, Any] = {"similarity_method": "embedding" if semantic_similarity is not None else "lexical"}

        if output.error:
            return self._failed("provider_error", [output.error], scores, details)
        if not answer:
            return self._failed("empty_response", ["Model returned an empty response"], scores, details)
        if case.expected_format == "json":
            try:
                json.loads(re.sub(r"^```(?:json)?|```$", "", answer.strip(), flags=re.MULTILINE).strip())
            except ValueError:
                return self._failed("format_violation", ["Expected valid JSON output"], scores, details)

        refused = is_refusal(answer)
        details["refusal"] = refused
        hallucinations: list[Hallucination] = []

        if not case.answerable:
            # The correct behaviour is to abstain; any substantive claim is a hallucination.
            ok = refused
            scores.update(correctness=1.0 if ok else 0.0, completeness=1.0 if ok else 0.0,
                          similarity=1.0 if ok else 0.0, relevance=1.0 if ok else self.relevance(case.input, answer),
                          groundedness=1.0 if ok else None)
            if not ok:
                g, hallucinations = (self.groundedness(answer, case.context, case.input) if case.context else (0.0, []))
                scores["groundedness"] = g
                hallucinations = hallucinations or [Hallucination(answer[:300], "Answered a question the source cannot answer", 0.0)]
                reasons.append("Question is unanswerable from the source, but the model did not abstain")
        else:
            if case.reference:
                sim = self.similarity(answer, case.reference, semantic_similarity)
                corr, notes = self.correctness(answer, case.reference, sim)
                reasons.extend(notes)
                if corr >= 1.0:  # exact / contained reference: semantically equivalent by construction
                    sim = max(sim, 0.95)
                scores.update(similarity=sim, correctness=corr, completeness=self.completeness(answer, case.reference))
            scores["relevance"] = self.relevance(case.input, answer)
            if scores["correctness"] is not None:  # a correct answer is, by definition, relevant
                scores["relevance"] = max(scores["relevance"] or 0.0, 0.95 * scores["correctness"])
            if refused:
                scores["relevance"] = min(scores["relevance"] or 0.0, 0.4)
            if case.context:
                if refused:
                    scores["groundedness"] = 1.0
                else:
                    claims_text = _json_leaf_text(answer) or answer  # for JSON, ground the values, not the keys
                    scores["groundedness"], hallucinations = self.groundedness(claims_text, case.context, case.input)

        heuristic = self._weighted(scores)
        judge_scores = _normalize_judge(judge)
        if judge_scores:
            scores["judge"] = sum(judge_scores.values()) / len(judge_scores)
            overall = (1 - self.config.judge_weight) * heuristic + self.config.judge_weight * scores["judge"]
            details["judge"] = {**judge_scores, "rationale": (judge or {}).get("rationale")}
        else:
            overall = heuristic

        has_hard_hallucination = any("not found in source" in h.reason or "Contradicts" in h.reason or "unanswerable" in h.reason
                                     for h in hallucinations)
        g = scores.get("groundedness")
        hallucination = bool(hallucinations) and (has_hard_hallucination or (g is not None and g < self.config.groundedness_threshold))
        if not case.answerable and not refused:
            hallucination = True

        truncated = output.finish_reason in {"length", "max_tokens", "MAX_TOKENS"}
        details["truncated"] = truncated
        passed = overall >= self.config.pass_threshold and not hallucination and not truncated
        category = None if passed else self._classify(case, answer, output, scores, refused, hallucination, reasons)
        for h in hallucinations:
            reasons.append(f"{h.reason}: “{h.text[:140]}”")
        return EvalResult(
            scores={k: (round(v, 4) if isinstance(v, float) else v) for k, v in scores.items()},
            overall=round(overall, 4), passed=passed, hallucination=hallucination,
            failure_category=category, failure_reasons=reasons, hallucinations=hallucinations, details=details,
        )

    # ----------------------------------------------------------------- helpers
    def answer_in_context(self, case: EvalCase) -> float:
        """Estimate whether the retrieved context contains the reference answer (0-1).

        Terms already present in the question are ignored, since they do not show that the
        *answer* was retrieved. Lexical similarity to the best context sentence is used as a
        second signal for paraphrased references.
        """
        if not (case.context and case.reference):
            return 1.0
        distinctive = key_terms(case.reference) - key_terms(case.input) - {"yes", "no"}
        cov = coverage(distinctive, case.context) if distinctive else 1.0
        best_sim = max((self.vec.similarity(case.reference, s) for s in split_sentences(case.context)), default=0.0)
        return max(cov, min(1.0, best_sim / 0.6))

    def _weighted(self, scores: dict[str, float | None]) -> float:
        num = den = 0.0
        for k, w in self.config.weights.items():
            v = scores.get(k)
            if v is not None:
                num += w * v
                den += w
        return num / den if den else 0.0

    def _classify(self, case: EvalCase, answer: str, output: ModelOutput, scores: dict[str, float | None],
                  refused: bool, hallucination: bool, reasons: list[str]) -> str:
        if case.answerable and case.context and case.reference and not refused:
            in_ctx = self.answer_in_context(case)
            if in_ctx < 0.4:
                reasons.append(f"Retrieved context covers only {in_ctx:.0%} of the reference answer")
                return "retrieval_failure"
        if hallucination:
            return "hallucination"
        if refused and case.answerable:
            if case.context and case.reference and self.answer_in_context(case) < 0.4:
                return "retrieval_failure"
            return "unwarranted_refusal"
        rel = scores.get("relevance") or 0.0
        if rel < 0.35:
            return "off_topic"
        comp, corr = scores.get("completeness"), scores.get("correctness")
        if output.finish_reason in {"length", "max_tokens", "MAX_TOKENS"}:  # truncated by the token limit
            reasons.append("Generation was truncated by the token limit")
            return "incomplete_answer"
        if comp is not None and corr is not None and comp < 0.6 and corr >= 0.3 and not any("mismatch" in r or "Expected '" in r for r in reasons):
            return "incomplete_answer"
        return "incorrect_reasoning"

    @staticmethod
    def _failed(category: str, reasons: list[str], scores: dict[str, float | None], details: dict[str, Any]) -> EvalResult:
        zeroed = {k: 0.0 for k in scores}
        return EvalResult(zeroed, 0.0, False, False, category, reasons, [], details)


def _json_leaf_text(answer: str) -> str | None:
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", answer.strip(), flags=re.MULTILINE).strip())
    except ValueError:
        return None
    leaves: list[str] = []

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
        elif x is not None:
            leaves.append(str(x))

    walk(data)
    return ". ".join(leaves) + "." if leaves else None


def _normalize_judge(judge: dict[str, Any] | None) -> dict[str, float]:
    if not judge:
        return {}
    out: dict[str, float] = {}
    for key in ("correctness", "relevance", "groundedness", "completeness"):
        v = judge.get(key)
        if isinstance(v, (int, float)):
            out[key] = _clip((float(v) - 1) / 4 if v > 1 else float(v))  # accept 1-5 or 0-1 scales
    return out
