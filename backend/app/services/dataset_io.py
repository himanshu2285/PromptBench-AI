"""Parse uploaded CSV / JSON / JSONL evaluation datasets with automatic column mapping."""

from __future__ import annotations

import io
import json
import math
from typing import Any

import pandas as pd

CANDIDATES: dict[str, list[str]] = {
    "input": ["question", "input", "prompt", "query", "instruction", "user_input", "q"],
    "context": ["context", "contexts", "document", "documents", "passage", "source", "retrieved_context", "knowledge"],
    "reference": ["reference", "expected", "expected_output", "answer", "ground_truth", "target", "gold", "label", "ideal"],
    "category": ["category", "type", "topic", "tag", "task", "skill"],
    "id": ["id", "case_id", "item_id", "uid", "qid"],
}

MAX_ROWS = 5000


class DatasetParseError(ValueError):
    pass


def read_table(filename: str, raw: bytes) -> tuple[pd.DataFrame, str]:
    name = filename.lower()
    try:
        if name.endswith(".csv") or name.endswith(".tsv"):
            df = pd.read_csv(io.BytesIO(raw), sep="\t" if name.endswith(".tsv") else ",", dtype=str, keep_default_na=False)
            return df, "csv"
        text = raw.decode("utf-8-sig")
        if name.endswith(".jsonl") or name.endswith(".ndjson"):
            rows = [json.loads(line) for line in text.splitlines() if line.strip()]
            return pd.DataFrame(rows), "jsonl"
        data = json.loads(text)
    except (UnicodeDecodeError, json.JSONDecodeError, pd.errors.ParserError) as exc:
        raise DatasetParseError(f"Could not parse {filename}: {exc}") from exc
    if isinstance(data, dict):
        for key in ("items", "data", "examples", "rows", "test_cases"):
            if isinstance(data.get(key), list):
                data = data[key]
                break
    if not isinstance(data, list) or not data or not all(isinstance(r, dict) for r in data):
        raise DatasetParseError("JSON must be a list of objects, or an object with an 'items' list")
    return pd.DataFrame(data), "json"


def detect_mapping(columns: list[str]) -> dict[str, str | None]:
    lower = {c.lower().strip(): c for c in columns}
    mapping: dict[str, str | None] = {}
    used: set[str] = set()
    for field, names in CANDIDATES.items():
        found = next((lower[n] for n in names if n in lower and lower[n] not in used), None)
        mapping[field] = found
        if found:
            used.add(found)
    return mapping


def _clean(v: Any) -> Any:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def _as_text(v: Any) -> str | None:
    v = _clean(v)
    if v is None:
        return None
    if isinstance(v, list):
        return "\n\n".join(str(x) for x in v if _clean(x) is not None) or None
    if isinstance(v, dict):
        return json.dumps(v, ensure_ascii=False)
    return str(v)


def to_items(df: pd.DataFrame, mapping: dict[str, str | None]) -> list[dict[str, Any]]:
    if not mapping.get("input") or mapping["input"] not in df.columns:
        raise DatasetParseError(f"No input column found. Expected one of: {', '.join(CANDIDATES['input'])}")
    if len(df) > MAX_ROWS:
        raise DatasetParseError(f"Datasets are limited to {MAX_ROWS} rows (got {len(df)})")
    mapped = {c for c in mapping.values() if c}
    items: list[dict[str, Any]] = []
    for _, row in df.iterrows():
        text = _as_text(row.get(mapping["input"]))
        if not text:
            continue
        meta: dict[str, Any] = {}
        for col in df.columns:
            if col in mapped:
                continue
            val = _clean(row.get(col))
            if val is None:
                continue
            if isinstance(val, dict) and col == "metadata":
                meta.update(val)
            elif col == "answerable":
                meta["answerable"] = str(val).lower() not in {"false", "0", "no"}
            else:
                meta[col] = val
        category = _as_text(row.get(mapping["category"])) if mapping.get("category") else None
        if "answerable" not in meta and category and category.lower() in {"unanswerable", "no-answer", "no_answer"}:
            meta["answerable"] = False
        items.append({
            "input": text,
            "context": _as_text(row.get(mapping["context"])) if mapping.get("context") else None,
            "reference": _as_text(row.get(mapping["reference"])) if mapping.get("reference") else None,
            "category": category,
            "external_id": _as_text(row.get(mapping["id"])) if mapping.get("id") else None,
            "meta": meta,
        })
    if not items:
        raise DatasetParseError("The file contains no rows with a non-empty input")
    return items


def parse_dataset(filename: str, raw: bytes, overrides: dict[str, str | None] | None = None) -> dict[str, Any]:
    df, fmt = read_table(filename, raw)
    mapping = detect_mapping([str(c) for c in df.columns])
    for k, v in (overrides or {}).items():  # explicit null means "do not use this column"
        if k in CANDIDATES:
            mapping[k] = v or None
    items = to_items(df, mapping)
    preview = df.head(5).astype(object).where(pd.notna(df.head(5)), None).to_dict(orient="records")
    return {"format": fmt, "columns": [str(c) for c in df.columns], "mapping": mapping, "items": items,
            "row_count": len(items), "preview": json.loads(json.dumps(preview, default=str))}
