export const SERIES_COLORS = ["#9F8CFF", "#38BDF8", "#34D399", "#F5B841", "#FB7185", "#FB923C", "#D48BFF", "#A3E635"];

export const seriesColor = (i: number) => SERIES_COLORS[i % SERIES_COLORS.length];

export const METRIC_LABELS: Record<string, string> = {
  overall: "Overall",
  correctness: "Correctness",
  groundedness: "Groundedness",
  relevance: "Answer relevance",
  completeness: "Completeness",
  similarity: "Semantic similarity",
  judge: "LLM judge",
};

export const FAILURE_LABELS: Record<string, string> = {
  hallucination: "Hallucination",
  retrieval_failure: "Retrieval failure",
  incomplete_answer: "Incomplete answer",
  incorrect_reasoning: "Incorrect reasoning",
  unwarranted_refusal: "Unwarranted refusal",
  off_topic: "Off-topic",
  format_violation: "Format violation",
  empty_response: "Empty response",
  provider_error: "Provider error",
};

export const FAILURE_COLORS: Record<string, string> = {
  hallucination: "#FB7185",
  retrieval_failure: "#38BDF8",
  incomplete_answer: "#F5B841",
  incorrect_reasoning: "#9F8CFF",
  unwarranted_refusal: "#FB923C",
  off_topic: "#D48BFF",
  format_violation: "#A3E635",
  empty_response: "#6B6E8C",
  provider_error: "#9A9CB8",
};

/** Backend timestamps from SQLite come without a zone; they are UTC. */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  const d = new Date(hasZone ? value : `${value}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function pct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return `${(v * 100).toFixed(digits)}%`;
}

export function score(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return v.toFixed(digits);
}

export function ms(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  return v >= 1000 ? `${(v / 1000).toFixed(2)}s` : `${Math.round(v)}ms`;
}

export function compact(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export function usd(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  if (v === 0) return "$0.00";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);
}

export function relTime(value: string | null | undefined): string {
  const d = parseDate(value);
  if (!d) return "–";
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return d.toLocaleDateString("en", { month: "short", day: "numeric" });
}

export function dateTime(value: string | null | undefined): string {
  const d = parseDate(value);
  return d ? d.toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
}

/** Text colour class for a 0–1 quality score. */
export function scoreTone(v: number | null | undefined): string {
  if (v === null || v === undefined) return "text-fg-subtle";
  if (v >= 0.85) return "text-mint-400";
  if (v >= 0.7) return "text-sky-400";
  if (v >= 0.5) return "text-amber-400";
  return "text-coral-400";
}

export function scoreHex(v: number | null | undefined): string {
  if (v === null || v === undefined) return "#6B6E8C";
  if (v >= 0.85) return "#34D399";
  if (v >= 0.7) return "#38BDF8";
  if (v >= 0.5) return "#F5B841";
  return "#FB7185";
}

export function providerLabel(p: string): string {
  return (
    { ollama: "Ollama", gemini: "Gemini", openai: "OpenAI", groq: "Groq", openrouter: "OpenRouter", local_openai: "Local API", simulator: "Simulator" }[p] ?? p
  );
}
