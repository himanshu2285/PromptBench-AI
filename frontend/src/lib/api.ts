import useSWR, { type SWRConfiguration } from "swr";

export type Scores = Partial<Record<"correctness" | "groundedness" | "relevance" | "completeness" | "similarity" | "judge", number | null>>;

export interface RunSummary {
  count: number;
  overall?: number | null;
  correctness?: number | null;
  groundedness?: number | null;
  relevance?: number | null;
  completeness?: number | null;
  similarity?: number | null;
  judge?: number | null;
  pass_rate?: number;
  hallucination_rate?: number;
  error_rate?: number;
  latency_mean_ms?: number | null;
  latency_p50_ms?: number | null;
  latency_p95_ms?: number | null;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost_usd?: number;
  failures?: Record<string, number>;
}

export interface Run {
  id: string;
  position: number;
  prompt_version_id: string | null;
  prompt_label: string;
  template: string;
  system_prompt: string | null;
  provider: string;
  model: string;
  params: { temperature?: number; max_tokens?: number };
  label: string;
  status: string;
  simulated: boolean;
  summary: RunSummary;
  finished_at: string | null;
}

export type ExperimentStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface Experiment {
  id: string;
  name: string;
  description: string | null;
  dataset_id: string;
  dataset_name: string | null;
  status: ExperimentStatus;
  config: {
    judge?: { provider: string; model: string } | null;
    use_embeddings?: boolean;
    pass_threshold?: number;
    concurrency?: number;
    sample_count?: number;
    models?: { provider: string; model: string; temperature: number; max_tokens: number }[];
  };
  tags: string[];
  simulated: boolean;
  total_cases: number;
  completed_cases: number;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  runs: Run[];
}

export interface Dataset {
  id: string;
  name: string;
  description: string | null;
  source_format: string;
  item_count: number;
  categories: string[];
  has_context: boolean;
  has_reference: boolean;
  created_at: string;
}

export interface DatasetDetail extends Dataset {
  stats: {
    categories: Record<string, number>;
    avg_input_words: number;
    with_context: number;
    with_reference: number;
    unanswerable: number;
    experiments: number;
  };
}

export interface DatasetItem {
  id: string;
  position: number;
  external_id: string | null;
  input: string;
  context: string | null;
  reference: string | null;
  category: string | null;
  meta: Record<string, unknown>;
}

export interface PromptVersion {
  id: string;
  prompt_id: string;
  version: number;
  template: string;
  system_prompt: string | null;
  notes: string | null;
  variables: string[];
  created_at: string;
}

export interface Prompt {
  id: string;
  name: string;
  description: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
  versions: PromptVersion[];
  runs?: number;
  best_score?: number | null;
}

export interface HallucinationSpan {
  text: string;
  reason: string;
  support: number;
}

export interface Result {
  id: string;
  run_id: string;
  item_id: string;
  position: number;
  rendered_prompt: string | null;
  output: string | null;
  error: string | null;
  latency_ms: number | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  cost_usd: number;
  finish_reason: string | null;
  scores: Scores;
  overall: number;
  passed: boolean;
  hallucination: boolean;
  failure_category: string | null;
  failure_reasons: string[];
  hallucinations: HallucinationSpan[];
  details: Record<string, unknown>;
  item: { input: string; context: string | null; reference: string | null; category: string | null; external_id: string | null; meta: Record<string, unknown> };
}

export interface Kpi {
  value: number | null;
  delta: number | null;
  series: (number | null)[];
}

export interface Alert {
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
  at: string;
  experiment_id?: string;
}

export interface ExperimentCard {
  id: string;
  name: string;
  status: ExperimentStatus;
  simulated: boolean;
  created_at: string;
  dataset_name: string | null;
  runs: number;
  progress: number;
  best_label: string | null;
  best_score: number | null;
}

export interface ModelRow {
  model: string;
  provider: string;
  simulated: boolean;
  evaluations: number;
  quality: number | null;
  pass_rate: number;
  latency_p95_ms: number | null;
  hallucination_rate: number;
  cost_usd: number;
  cost_per_1k_tokens: number;
  dimensions: Record<string, number | null>;
}

export interface Dashboard {
  window_days: number;
  has_data: boolean;
  simulated_share: number;
  kpis: Record<"quality" | "evaluations" | "pass_rate" | "latency_p95" | "tokens" | "cost" | "hallucination_rate", Kpi>;
  days: string[];
  trend: { model: string; points: { date: string; value: number }[] }[];
  categories: { category: string; count: number }[];
  failures: { category: string; count: number; description: string }[];
  models: ModelRow[];
  alerts: Alert[];
  recent_experiments: ExperimentCard[];
}

export interface Pairwise {
  baseline: string;
  candidate: string;
  n: number;
  mean_diff: number;
  ci95: [number, number];
  prob_b_better: number;
  significant: boolean;
  wins: number;
  losses: number;
  ties: number;
}

export interface Comparison {
  runs: { id: string; label: string; prompt_label: string; model: string; provider: string; simulated: boolean; summary: RunSummary }[];
  matrix: {
    item_id: string;
    position: number;
    input: string;
    category: string | null;
    spread: number;
    cells: Record<string, { overall: number; passed: boolean; failure: string | null; result_id: string }>;
  }[];
  categories: { category: string; scores: Record<string, number> }[];
  pairwise: Pairwise[];
  latency: Record<string, number[]>;
  failures: Record<string, Record<string, number>>;
}

export interface RunOption {
  id: string;
  label: string;
  model: string;
  provider: string;
  experiment_id: string;
  experiment_name: string;
  dataset_id: string;
  created_at: string;
  simulated: boolean;
  overall: number | null;
  pass_rate: number | null;
}

export interface RunComparison {
  a: { id: string; label: string; experiment_id: string; summary: RunSummary; simulated: boolean };
  b: { id: string; label: string; experiment_id: string; summary: RunSummary; simulated: boolean };
  stats: Pairwise;
  rows: {
    item_id: string;
    input: string;
    category: string | null;
    delta: number;
    a: { overall: number; passed: boolean; failure: string | null; output: string | null; result_id: string };
    b: { overall: number; passed: boolean; failure: string | null; output: string | null; result_id: string };
  }[];
  transitions: { fixed: number; regressed: number; still_failing: number; still_passing: number };
}

export interface FailureReport {
  total_results: number;
  total_failures: number;
  categories: { category: string; count: number; description: string }[];
  by_model: { model: string; counts: Record<string, number> }[];
  by_item_category: { category: string; counts: Record<string, number> }[];
  hardest_cases: { item_id: string; input: string; category: string | null; failures: number; top_failure: string }[];
  examples: {
    result_id: string;
    experiment_id: string;
    experiment_name: string;
    run_label: string;
    model: string;
    simulated: boolean;
    category: string;
    input: string;
    reference: string | null;
    output: string | null;
    error: string | null;
    overall: number;
    reasons: string[];
    hallucinations: HallucinationSpan[];
    item_category: string | null;
  }[];
  taxonomy: Record<string, string>;
}

export interface ProviderStatus {
  name: string;
  label: string;
  kind: "local" | "api" | "simulated";
  free: boolean;
  key_env: string | null;
  suggested: string[];
  docs: string | null;
  configured: boolean;
  reachable: boolean | null;
  models: string[];
  error: string | null;
  supports_embeddings: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const body = await res.json();
    if (typeof body.detail === "string") message = body.detail;
    else if (Array.isArray(body.detail)) message = body.detail.map((d: { msg?: string }) => d.msg).join("; ");
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(res.status, message);
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: isForm ? init?.headers : { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body ?? {}) });

export const del = (path: string) => api<void>(path, { method: "DELETE" });

export function useApi<T>(path: string | null, config?: SWRConfiguration<T>) {
  return useSWR<T>(path, (p: string) => api<T>(p), { revalidateOnFocus: false, ...config });
}