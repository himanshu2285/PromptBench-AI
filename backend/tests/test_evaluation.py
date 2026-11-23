import asyncio
import json
import pathlib

import pytest

from app.evaluation.engine import EngineOptions, ExperimentEngine, Variant, render_template, template_variables
from app.evaluation.judge import parse_judge_response
from app.evaluation.metrics import EvalCase, Evaluator, ModelOutput, is_refusal
from app.evaluation.stats import aggregate, paired_bootstrap
from app.evaluation.text import LexicalVectorizer, extract_numbers, split_sentences, stem
from app.providers import get_provider

CTX = ("Deleted files are kept in the Recycle Bin for 30 days on Starter and 90 days on Team. "
       "Enterprise administrators can set a custom retention period of up to 7 years. "
       "Files permanently removed from the Recycle Bin cannot be recovered by support.")


@pytest.fixture
def ev() -> Evaluator:
    return Evaluator(LexicalVectorizer().fit([CTX]))


def case(q, ref, ctx=CTX, **meta):
    return EvalCase(input=q, reference=ref, context=ctx, metadata=meta)


def test_text_utils():
    assert extract_numbers("costs $1,200 and 99.95% uptime, 3 devices") == {"1200", "99.95%", "3"}
    assert stem("files") == stem("file") and stem("deleted") == stem("delete") and stem("kept") == "keep"
    assert len(split_sentences("First one. Second one!\n- bullet item")) == 3


def test_correct_answer_passes(ev):
    r = ev.evaluate(case("How long are deleted files kept on Team?", "Deleted files are kept for 90 days on the Team plan."),
                    ModelOutput(text="On the Team plan, deleted files are kept for 90 days."))
    assert r.passed and r.scores["correctness"] > 0.8 and r.scores["groundedness"] == 1.0


def test_numeric_hallucination_detected(ev):
    r = ev.evaluate(case("How long are deleted files kept on Team?", "Deleted files are kept for 90 days on the Team plan."),
                    ModelOutput(text="Deleted files are kept for 180 days on the Team plan."))
    assert not r.passed and r.hallucination and r.failure_category == "hallucination"
    assert any("180" in h.reason for h in r.hallucinations)


def test_invented_claim_detected(ev):
    r = ev.evaluate(case("How long are deleted files kept on Team?", "Deleted files are kept for 90 days on the Team plan."),
                    ModelOutput(text="Deleted files are kept for 90 days on Team. It is also covered by a 120-day money-back guarantee."))
    assert r.hallucination and r.scores["groundedness"] < 1.0


def test_yes_no_polarity(ev):
    c = case("Can support recover permanently removed files?", "No, files permanently removed cannot be recovered by support.")
    assert ev.evaluate(c, ModelOutput(text="No, support cannot recover files permanently removed from the Recycle Bin.")).passed
    bad = ev.evaluate(c, ModelOutput(text="Yes, support can recover them on request."))
    assert not bad.passed and bad.scores["correctness"] <= 0.1


def test_unanswerable(ev):
    c = case("Is there a student discount?", "The provided context does not contain this information.", answerable=False)
    assert ev.evaluate(c, ModelOutput(text="The provided context does not contain this information.")).passed
    r = ev.evaluate(c, ModelOutput(text="Yes, students get 50% off all plans."))
    assert not r.passed and r.failure_category == "hallucination"


def test_retrieval_failure(ev):
    c = case("What is the maximum file size?", "The maximum single file size is 250 GB.",
             ctx="Single sign-on supports SAML 2.0 and OpenID Connect.")
    r = ev.evaluate(c, ModelOutput(text="The maximum single file size is 250 GB."))
    assert r.failure_category == "retrieval_failure"


def test_unwarranted_refusal(ev):
    r = ev.evaluate(case("How long are deleted files kept on Team?", "Deleted files are kept for 90 days on the Team plan."),
                    ModelOutput(text="I don't know based on the provided documentation."))
    assert is_refusal("The provided context does not contain this information.")
    assert r.failure_category == "unwarranted_refusal"


def test_incomplete_and_truncated(ev):
    c = case("What retention applies on Starter and Team?", "Deleted files are kept for 30 days on Starter and 90 days on Team.")
    r = ev.evaluate(c, ModelOutput(text="Deleted files are kept for 30 days on Starter.", finish_reason="length"))
    assert r.failure_category == "incomplete_answer"


def test_format_and_errors(ev):
    c = EvalCase(input="x", reference='{"a": 1}', metadata={"expected_format": "json"})
    assert ev.evaluate(c, ModelOutput(text="a is 1")).failure_category == "format_violation"
    assert ev.evaluate(c, ModelOutput(text='```json\n{"a": 1}\n```')).failure_category is None
    assert ev.evaluate(c, ModelOutput(error="HTTP 429")).failure_category == "provider_error"
    assert ev.evaluate(c, ModelOutput(text="  ")).failure_category == "empty_response"


def test_judge_parsing_and_blend(ev):
    parsed = parse_judge_response('Sure!\n```json\n{"correctness": 5, "relevance": 4, "groundedness": 5, "rationale": "ok"}\n```')
    assert parsed and parsed["correctness"] == 5
    assert parse_judge_response("no json here") is None
    r = ev.evaluate(case("How long on Team?", "90 days on Team."), ModelOutput(text="90 days on Team."), judge=parsed)
    assert r.scores["judge"] is not None and 0 <= r.overall <= 1


def test_stats():
    s = aggregate([{"overall": 0.9, "passed": True, "latency_ms": 100, "scores": {"correctness": 1.0}},
                   {"overall": 0.3, "passed": False, "latency_ms": 300, "failure_category": "hallucination",
                    "hallucination": True, "scores": {"correctness": 0.2}}])
    assert s["pass_rate"] == 0.5 and s["failures"] == {"hallucination": 1} and abs(s["correctness"] - 0.6) < 1e-9
    bs = paired_bootstrap([0.5] * 20, [0.8] * 20)
    assert bs["significant"] and bs["wins"] == 20


def test_templates():
    t = "Context: {{ context }}\nQ: {{question}} ({{category}}) {{missing}}"
    assert template_variables(t) == ["context", "question", "category", "missing"]
    assert render_template(t, EvalCase(input="Why?", context="Because.", category="x")) == "Context: Because.\nQ: Why? (x) "


def test_engine_with_simulator_is_deterministic():
    data = json.loads((pathlib.Path(__file__).parents[1] / "app/seed/nimbus_docs_qa.json").read_text())
    cases = [EvalCase(input=i["question"], reference=i["reference"], context=i["context"], category=i["category"],
                      metadata=i["metadata"]) for i in data["items"]]
    sim = get_provider("simulator")
    sim.time_scale = 0

    def run():
        variants = [Variant("a", "A", "Q: {{question}}\nC: {{context}}", sim, "sim-small"),
                    Variant("b", "B", "Use only the context. If the answer is not in the context, say you don't know.\n"
                                      "{{context}}\n{{question}}", sim, "sim-small")]
        return asyncio.run(ExperimentEngine(cases, variants, EngineOptions(concurrency=8)).run())

    r1, r2 = run(), run()
    assert [x["overall"] for x in r1["a"]] == [x["overall"] for x in r2["a"]]
    assert len(r1["a"]) == len(cases) and all(x["simulated"] for x in r1["b"])
    # The grounded prompt should not hallucinate more than the baseline.
    assert aggregate(r1["b"])["hallucination_rate"] <= aggregate(r1["a"])["hallucination_rate"]
