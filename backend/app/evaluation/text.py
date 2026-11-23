"""Text normalisation, tokenisation and lexical vector-space utilities.

Everything here is dependency-light (stdlib + numpy) so the evaluation engine can
run offline, inside tests, and without any embedding provider configured.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Iterable, Sequence

import numpy as np

STOPWORDS = frozenset(
    """
    a an the and or but if then else of to in on at by for with from into onto over under about
    is are was were be been being am do does did done have has had having can could should would
    will shall may might must it its this that these those there here which who whom whose what
    when where why how as than so such not no nor too very just also only own same other some any
    each few more most both all i me my we our you your he him his she her they them their
    up down out off again further once s t don doesn didn won isn aren wasn weren hasn haven
    """.split()
)

# Words that carry polarity; used for contradiction detection.
NEGATIONS = frozenset({"not", "no", "never", "none", "cannot", "can't", "won't", "isn't", "aren't",
                       "wasn't", "weren't", "doesn't", "don't", "didn't", "without", "neither", "nor"})

QUESTION_WORDS = frozenset({"what", "which", "who", "whom", "whose", "when", "where", "why", "how",
                            "does", "do", "did", "is", "are", "can", "list", "name", "explain",
                            "describe", "many", "much"})

_WORD_RE = re.compile(r"[a-z0-9]+(?:[.'][a-z0-9]+)*", re.IGNORECASE)
_NUM_RE = re.compile(r"(?<![\w.])[-+]?\$?\d[\d,]*(?:\.\d+)?%?")
_SENT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])|\n+")


def normalize(text: str | None) -> str:
    if not text:
        return ""
    text = text.lower().replace("’", "'").replace("‘", "'")
    text = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text)  # 1,024 -> 1024
    text = re.sub(r"[`*_#>|]", " ", text)  # strip markdown noise
    return re.sub(r"\s+", " ", text).strip()


IRREGULAR = {"kept": "keep", "paid": "pay", "made": "make", "sent": "send", "built": "build", "went": "go",
             "gave": "give", "given": "give", "took": "take", "taken": "take", "chose": "choose", "chosen": "choose",
             "ran": "run", "held": "hold", "left": "leave", "lost": "lose", "met": "meet", "sold": "sell", "told": "tell"}


def stem(word: str) -> str:
    """Small, conservative suffix stripper so plural/tense variants match."""
    out = _stem(word)
    return out[:-1] if len(out) > 4 and out.endswith("e") and not out.endswith("ee") else out


def _stem(word: str) -> str:
    if word in IRREGULAR:
        return IRREGULAR[word]
    if len(word) <= 3 or word.isdigit():
        return word
    for suffix in ("ational", "ization", "fulness", "ousness", "iveness", "ations", "ation",
                   "ments", "ment", "ness", "ings", "ing", "edly", "ly", "ed"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            word = word[: -len(suffix)]
            if suffix in ("ing", "ings", "ed") and len(word) > 3 and word[-1] == word[-2] and word[-1] not in "lsz":
                word = word[:-1]  # stopped -> stop
            return word
    if word.endswith(("ies", "ied")) and len(word) > 4:
        return word[:-3] + "y"
    if word.endswith(("sses", "xes", "ches", "shes", "zes")):
        return word[:-2]
    if word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def words(text: str | None) -> list[str]:
    return _WORD_RE.findall(normalize(text))


def content_tokens(text: str | None, *, drop: Iterable[str] = ()) -> list[str]:
    extra = set(drop)
    return [stem(w) for w in words(text) if w not in STOPWORDS and w not in extra and len(w) > 1]


def extract_numbers(text: str | None) -> set[str]:
    """Return canonicalised numeric literals ("1,024" -> "1024", "$5" -> "5", "20%" -> "20%")."""
    out: set[str] = set()
    for raw in _NUM_RE.findall(text or ""):
        val = raw.replace(",", "").replace("$", "").lstrip("+")
        if val.endswith("."):
            val = val[:-1]
        try:
            f = float(val.rstrip("%"))
        except ValueError:
            continue
        canon = (str(int(f)) if f.is_integer() else f"{f:g}") + ("%" if val.endswith("%") else "")
        out.add(canon)
    return out


def split_sentences(text: str | None) -> list[str]:
    if not text:
        return []
    # Treat list bullets as sentence boundaries too.
    text = re.sub(r"(?m)^\s*(?:[-*•]|\d+[.)])\s+", "\n", text)
    parts = [p.strip(" \t-*") for p in _SENT_RE.split(text.strip())]
    return [p for p in parts if len(p) > 2 and re.search(r"[A-Za-z0-9]", p)]


def has_negation(text: str) -> bool:
    lowered = normalize(text)
    return any(tok in NEGATIONS for tok in re.findall(r"[a-z']+", lowered)) or "n't" in lowered


def char_ngrams(text: str, n: int = 3) -> Counter:
    t = f" {normalize(text)} "
    return Counter(t[i : i + n] for i in range(max(0, len(t) - n + 1)))


def dice(a: Counter, b: Counter) -> float:
    if not a or not b:
        return 0.0
    inter = sum((a & b).values())
    return 2 * inter / (sum(a.values()) + sum(b.values()))


@dataclass
class LexicalVectorizer:
    """TF-IDF vectorizer fitted on the experiment corpus (inputs, contexts, references).

    Fitting on the dataset corpus gives meaningful IDF weights, so rare, informative
    terms (product names, numbers) dominate similarity the way embeddings would.
    """

    idf: dict[str, float] = field(default_factory=dict)
    default_idf: float = 1.0

    def fit(self, documents: Sequence[str]) -> "LexicalVectorizer":
        df: Counter = Counter()
        docs = [d for d in documents if d]
        for doc in docs:
            df.update(set(content_tokens(doc)))
        n = max(1, len(docs))
        self.idf = {t: math.log((1 + n) / (1 + c)) + 1.0 for t, c in df.items()}
        self.default_idf = math.log(1 + n) + 1.0
        return self

    def vector(self, text: str) -> dict[str, float]:
        tf = Counter(content_tokens(text))
        vec = {t: (1 + math.log(c)) * self.idf.get(t, self.default_idf) for t, c in tf.items()}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        return {t: v / norm for t, v in vec.items()}

    def cosine(self, a: str, b: str) -> float:
        va, vb = self.vector(a), self.vector(b)
        if not va or not vb:
            return 0.0
        if len(va) > len(vb):
            va, vb = vb, va
        return float(sum(w * vb.get(t, 0.0) for t, w in va.items()))

    def similarity(self, a: str, b: str) -> float:
        """Blend of IDF-weighted word cosine and character-trigram Dice (robust to morphology)."""
        if not a or not b:
            return 0.0
        return float(np.clip(0.75 * self.cosine(a, b) + 0.25 * dice(char_ngrams(a), char_ngrams(b)), 0, 1))


def cosine_dense(a: Sequence[float], b: Sequence[float]) -> float:
    va, vb = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    return float(va @ vb / denom) if denom else 0.0
