"use client";

import clsx from "clsx";
import { Check, Database, Play, Plus, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, ErrorNote, Field, Skeleton } from "@/components/ui/primitives";
import { post, useApi, type Dataset, type Experiment, type Prompt, type ProviderStatus } from "@/lib/api";
import { providerLabel } from "@/lib/format";

interface ModelChoice {
  provider: string;
  model: string;
  temperature: number;
  max_tokens: number;
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-iris-500/15 font-display text-xs font-semibold text-iris-300">{n}</span>
        <div>
          <h2 className="panel-title">{title}</h2>
          {hint ? <p className="panel-sub mt-0.5">{hint}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function NewExperimentForm() {
  const router = useRouter();
  const params = useSearchParams();
  const datasets = useApi<Dataset[]>("/datasets");
  const prompts = useApi<Prompt[]>("/prompts");
  const providers = useApi<ProviderStatus[]>("/providers");

  const [datasetId, setDatasetId] = useState<string>(params.get("dataset") ?? "");
  const [versionIds, setVersionIds] = useState<string[]>(params.getAll("version"));
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [draft, setDraft] = useState<ModelChoice>({ provider: "simulator", model: "sim-large", temperature: 0, max_tokens: 512 });
  const [name, setName] = useState("");
  const [threshold, setThreshold] = useState(0.7);
  const [concurrency, setConcurrency] = useState(4);
  const [sample, setSample] = useState<string>("");
  const [judgeOn, setJudgeOn] = useState(false);
  const [judge, setJudge] = useState({ provider: "gemini", model: "gemini-2.5-flash" });
  const [embOn, setEmbOn] = useState(false);
  const [embProvider, setEmbProvider] = useState("ollama");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Pick a sensible default provider once statuses arrive: first reachable real provider, else the simulator.
  useEffect(() => {
    if (!providers.data || models.length) return;
    const real = providers.data.find((p) => p.kind !== "simulated" && p.configured && p.reachable);
    if (real) setDraft((d) => ({ ...d, provider: real.name, model: real.models[0] ?? real.suggested[0] ?? "" }));
  }, [providers.data, models.length]);

  useEffect(() => {
    if (!datasetId && datasets.data?.length) setDatasetId(datasets.data[0].id);
  }, [datasets.data, datasetId]);

  const dataset = datasets.data?.find((d) => d.id === datasetId);
  const selectedVersions = useMemo(
    () => (prompts.data ?? []).flatMap((p) => p.versions.filter((v) => versionIds.includes(v.id)).map((v) => ({ prompt: p, version: v }))),
    [prompts.data, versionIds],
  );
  const providerInfo = providers.data?.find((p) => p.name === draft.provider);
  const modelOptions = providerInfo ? Array.from(new Set([...providerInfo.models, ...providerInfo.suggested])) : [];

  const cases = sample ? Math.min(Number(sample) || 0, dataset?.item_count ?? 0) : dataset?.item_count ?? 0;
  const calls = cases * selectedVersions.length * models.length;
  const autoName = selectedVersions.length && dataset ? `${Array.from(new Set(selectedVersions.map((s) => s.prompt.name))).join(" + ")} on ${dataset.name}` : "";

  const missingVars = selectedVersions.filter(({ version }) => version.variables.includes("context")).length > 0 && dataset && !dataset.has_context;

  function toggleVersion(id: string) {
    setVersionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids.length >= 8 ? ids : [...ids, id]));
  }

  function addModel() {
    if (!draft.model.trim()) return;
    const key = (m: ModelChoice) => `${m.provider}|${m.model}|${m.temperature}`;
    if (models.some((m) => key(m) === key(draft))) return;
    setModels((ms) => [...ms, { ...draft, model: draft.model.trim() }]);
  }

  async function submit() {
    setError(null);
    setSubmitting(true);
    try {
      const exp = await post<Experiment>("/experiments", {
        name: name.trim() || autoName || "Untitled experiment",
        dataset_id: datasetId,
        prompt_version_ids: versionIds,
        models,
        judge: judgeOn ? judge : null,
        use_embeddings: embOn,
        embedding_provider: embOn ? embProvider : null,
        pass_threshold: threshold,
        concurrency,
        sample_size: sample ? Number(sample) : null,
      });
      router.push(`/experiments/${exp.id}`);
    } catch (e) {
      setError(e);
      setSubmitting(false);
    }
  }

  const ready = datasetId && versionIds.length > 0 && models.length > 0;

  return (
    <>
      <PageHeader title="New experiment" description="Pick what to test and what to test it on. Every prompt version runs against every model, case by case." />
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Step n={1} title="Dataset" hint="The test cases every variant will answer.">
            {datasets.isLoading ? (
              <Skeleton className="h-24" />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {datasets.data?.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setDatasetId(d.id)}
                    className={clsx(
                      "cursor-pointer rounded-lg border px-3.5 py-3 text-left transition",
                      d.id === datasetId ? "border-iris-400/60 bg-iris-500/10" : "border-line bg-ink-850 hover:border-line-strong",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium text-fg">
                        <Database className="h-3.5 w-3.5 text-fg-subtle" />
                        {d.name}
                      </span>
                      {d.id === datasetId ? <Check className="h-4 w-4 text-iris-300" /> : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Badge>{d.item_count} cases</Badge>
                      {d.has_context ? <Badge tone="info">Has context</Badge> : null}
                      {d.has_reference ? <Badge tone="success">Has references</Badge> : null}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Step>

          <Step n={2} title="Prompt versions" hint="Select two or more versions to A/B test them. Up to 8.">
            {prompts.isLoading ? (
              <Skeleton className="h-24" />
            ) : (
              <div className="space-y-3">
                {prompts.data?.map((p) => (
                  <div key={p.id} className="rounded-lg border border-line bg-ink-850 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-sm font-medium text-fg">{p.name}</span>
                      <span className="text-2xs text-fg-subtle">{p.versions.length} versions</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {p.versions.map((v) => {
                        const on = versionIds.includes(v.id);
                        return (
                          <button
                            key={v.id}
                            onClick={() => toggleVersion(v.id)}
                            title={v.template}
                            className={clsx(
                              "flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition",
                              on ? "border-iris-400/60 bg-iris-500/15 text-fg" : "border-line text-fg-muted hover:border-line-strong hover:text-fg",
                            )}
                          >
                            <span className={clsx("grid h-3.5 w-3.5 place-items-center rounded border", on ? "border-iris-400 bg-iris-500" : "border-line-strong")}>
                              {on ? <Check className="h-2.5 w-2.5 text-white" /> : null}
                            </span>
                            v{v.version}
                            {v.notes ? <span className="max-w-[220px] truncate text-fg-subtle">{v.notes}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {missingVars ? (
              <p className="mt-3 text-xs text-amber-400">A selected prompt uses {"{{context}}"}, but this dataset has no context column. It will render empty.</p>
            ) : null}
          </Step>

          <Step n={3} title="Models" hint="Free options: Ollama runs locally, Gemini and Groq have free API tiers. The simulator needs nothing.">
            <div className="grid gap-3 md:grid-cols-[180px_1fr_110px_auto] md:items-end">
              <Field label="Provider">
                <select
                  className="field"
                  value={draft.provider}
                  onChange={(e) => {
                    const p = providers.data?.find((x) => x.name === e.target.value);
                    setDraft((d) => ({ ...d, provider: e.target.value, model: p?.models[0] ?? p?.suggested[0] ?? "" }));
                  }}
                >
                  {(providers.data ?? []).map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.label}
                      {p.kind !== "simulated" && !p.configured ? " (no key)" : p.reachable === false ? " (offline)" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Model">
                <input list="model-options" className="field font-mono text-xs" value={draft.model} onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))} placeholder="model name" />
                <datalist id="model-options">
                  {modelOptions.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </Field>
              <Field label="Temperature">
                <input type="number" min={0} max={2} step={0.1} className="field num" value={draft.temperature} onChange={(e) => setDraft((d) => ({ ...d, temperature: Number(e.target.value) }))} />
              </Field>
              <Button onClick={addModel} icon={<Plus className="h-4 w-4" />} disabled={!draft.model.trim()}>
                Add model
              </Button>
            </div>
            {providerInfo && providerInfo.kind !== "simulated" && (!providerInfo.configured || providerInfo.reachable === false) ? (
              <p className="mt-2 text-xs text-amber-400">
                {providerInfo.configured ? `${providerInfo.label} is not reachable: ${providerInfo.error ?? "unknown error"}` : `Set ${providerInfo.key_env} in .env to use ${providerInfo.label}.`}
              </p>
            ) : null}
            {models.length ? (
              <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
                {models.map((m, i) => (
                  <li key={`${m.provider}-${m.model}-${m.temperature}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <Badge tone={m.provider === "simulator" ? "violet" : "neutral"}>{providerLabel(m.provider)}</Badge>
                      <span className="truncate font-mono text-xs text-fg">{m.model}</span>
                      <span className="text-xs text-fg-subtle">temperature {m.temperature}</span>
                    </span>
                    <button onClick={() => setModels((ms) => ms.filter((_, j) => j !== i))} className="cursor-pointer rounded p-1 text-fg-subtle hover:text-coral-400" aria-label={`Remove ${m.model}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs text-fg-subtle">No models added yet.</p>
            )}
          </Step>

          <Step n={4} title="Scoring" hint="Heuristic metrics always run. A judge model and embeddings are optional.">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label={`Pass threshold: ${threshold.toFixed(2)}`} hint="Overall score needed to pass. Hallucinations always fail.">
                <input type="range" min={0.4} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full accent-iris-500" />
              </Field>
              <Field label="Parallel requests" hint="Per provider. Ollama is capped at 2.">
                <input type="number" min={1} max={32} className="field num" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} />
              </Field>
              <Field label="Sample size" hint={`Leave empty to run all ${dataset?.item_count ?? 0} cases.`}>
                <input type="number" min={1} className="field num" value={sample} onChange={(e) => setSample(e.target.value)} placeholder="All" />
              </Field>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className={clsx("rounded-lg border p-3", judgeOn ? "border-iris-400/40 bg-iris-500/[0.06]" : "border-line bg-ink-850")}>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={judgeOn} onChange={(e) => setJudgeOn(e.target.checked)} className="accent-iris-500" />
                  LLM-as-a-judge
                </label>
                <p className="mt-1 text-xs text-fg-subtle">A second model grades correctness, relevance, groundedness and completeness from 1 to 5. Blended 50/50 with the heuristic score.</p>
                {judgeOn ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <select className="field" value={judge.provider} onChange={(e) => setJudge((j) => ({ ...j, provider: e.target.value }))}>
                      {(providers.data ?? []).filter((p) => p.kind !== "simulated").map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <input className="field font-mono text-xs" value={judge.model} onChange={(e) => setJudge((j) => ({ ...j, model: e.target.value }))} />
                  </div>
                ) : null}
              </div>
              <div className={clsx("rounded-lg border p-3", embOn ? "border-iris-400/40 bg-iris-500/[0.06]" : "border-line bg-ink-850")}>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={embOn} onChange={(e) => setEmbOn(e.target.checked)} className="accent-iris-500" />
                  Embedding similarity
                </label>
                <p className="mt-1 text-xs text-fg-subtle">Uses embeddings for semantic similarity instead of the TF-IDF fallback. Falls back automatically on errors.</p>
                {embOn ? (
                  <select className="field mt-3" value={embProvider} onChange={(e) => setEmbProvider(e.target.value)}>
                    {(providers.data ?? []).filter((p) => p.supports_embeddings).map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </div>
          </Step>
        </div>

        <aside className="xl:sticky xl:top-6 xl:self-start">
          <div className="panel overflow-hidden">
            <div className="h-1 bg-brand-gradient" />
            <div className="space-y-4 p-5">
              <h2 className="panel-title">Run plan</h2>
              <Field label="Experiment name">
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={autoName || "Name this experiment"} />
              </Field>
              <dl className="space-y-2 text-sm">
                {[
                  ["Test cases", cases],
                  ["Prompt versions", selectedVersions.length],
                  ["Models", models.length],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <dt className="text-fg-muted">{k}</dt>
                    <dd className="num text-fg">{v}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-line pt-2">
                  <dt className="text-fg-muted">Model calls</dt>
                  <dd className="num font-display text-lg font-semibold text-fg">{calls + (judgeOn ? calls : 0)}</dd>
                </div>
              </dl>
              {selectedVersions.length === 1 && models.length === 1 ? (
                <p className="text-xs text-fg-subtle">Add a second prompt version or model to get a side-by-side comparison.</p>
              ) : null}
              <ErrorNote error={error} />
              <Button variant="primary" className="w-full" disabled={!ready} loading={submitting} onClick={submit} icon={<Play className="h-4 w-4" />}>
                Run experiment
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

export default function NewExperimentPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <NewExperimentForm />
    </Suspense>
  );
}
