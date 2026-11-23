"""End-to-end API tests against a temporary SQLite database (simulator provider, no network)."""

import os
import pathlib
import tempfile
import time

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("sqlalchemy")

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["SEED_DEMO_RUNS"] = "false"
os.environ["SIMULATOR_TIME_SCALE"] = "0"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

SAMPLES = pathlib.Path(__file__).resolve().parents[2] / "samples"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_seeded_library(client):
    assert client.get("/api/health").json()["status"] == "ok"
    names = {d["name"] for d in client.get("/api/datasets").json()}
    assert "Nimbus Vault Docs QA" in names
    assert any(p["name"] == "Docs QA" for p in client.get("/api/prompts").json())


def test_upload_and_run_experiment(client):
    with open(SAMPLES / "nimbus_docs_qa.csv", "rb") as f:
        r = client.post("/api/datasets/upload", files={"file": ("qa.csv", f, "text/csv")}, data={"name": "Uploaded QA"})
    assert r.status_code == 201, r.text
    ds = r.json()
    assert ds["item_count"] == 28 and ds["has_context"]

    prompt = next(p for p in client.get("/api/prompts").json() if p["name"] == "Docs QA")
    body = {"name": "API test", "dataset_id": ds["id"], "prompt_version_ids": [v["id"] for v in prompt["versions"]],
            "models": [{"provider": "simulator", "model": "sim-large"}, {"provider": "simulator", "model": "sim-small"}]}
    exp = client.post("/api/experiments", json=body).json()
    for _ in range(100):
        exp = client.get(f"/api/experiments/{exp['id']}").json()
        if exp["status"] in ("completed", "failed"):
            break
        time.sleep(0.1)
    assert exp["status"] == "completed", exp.get("error")
    assert exp["completed_cases"] == 28 * 4 and all(r["summary"]["count"] == 28 for r in exp["runs"])

    cmp = client.get(f"/api/experiments/{exp['id']}/comparison").json()
    assert len(cmp["matrix"]) == 28 and len(cmp["pairwise"]) == 3
    failed = client.get(f"/api/experiments/{exp['id']}/results", params={"outcome": "failed"}).json()
    assert failed["total"] > 0 and all(not i["passed"] for i in failed["items"])
    a, b = exp["runs"][0]["id"], exp["runs"][2]["id"]
    assert "stats" in client.get("/api/compare", params={"a": a, "b": b}).json()
    assert client.get(f"/api/experiments/{exp['id']}/export.csv").text.startswith("run,provider")

    dash = client.get("/api/dashboard").json()
    assert dash["has_data"] and dash["kpis"]["evaluations"]["value"] >= 112
    fail = client.get("/api/failures").json()
    assert fail["total_failures"] > 0 and fail["categories"]


def test_validation(client):
    assert client.post("/api/experiments", json={"name": "x", "dataset_id": "nope", "prompt_version_ids": ["x"],
                                                 "models": [{"provider": "simulator", "model": "sim-large"}]}).status_code == 422
    bad = client.post("/api/datasets/upload", files={"file": ("x.json", b'{"foo": 1}', "application/json")}, data={"name": "bad"})
    assert bad.status_code == 422
