"use client";

import clsx from "clsx";
import { FlaskConical, Play, Plus, ScrollText } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { HighlightedOutput } from "@/components/results";
import { Badge, Button, Drawer, Empty, ErrorNote, FailureTag, Field, Panel, ScoreValue, SimBadge, Skeleton, Tabs } from "@/components/ui/primitives";
import { post, useApi, type Dataset, type DatasetItem, type Prompt, type PromptVersion, type ProviderStatus, type Result } from "@/lib/api";
import { METRIC_LABELS, ms, relTime } from "@/lib/format";

/** Template text with {{variables}} highlighted. */
function TemplateView({ text }: { text: string }) {
  const parts = text.split(/(\{\{\s*\w+\s*\}\})/g);
  return (
    <pre className="whitespace-pre-wrap font-mono text-[0.8rem] leading-relaxed text-fg">
      {parts.map((p, i) =>
        /^\{\{/.test(p) ? (
          <span key={i} className="rounded bg-iris-500/15 px-1 text-iris-300">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </pre>
  );
}

/** Line diff (LCS) between two templates. */
function diffLines(a: string, b: string): { kind: "same" | "add" | "del"; text: string }[] {
  const x = a.split("\n");
  const y = b.split("\n");
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { kind: "same" | "add" | "del"; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      out.push({ kind: "same", text: x[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: "del", text: x[i++] });
    else out.push({ kind: "add", text: y[j++] });
  }
  while (i < x.length) out.push({ kind: "del", text: x[i++] });
  while (j < y.length) out.push({ kind: "add", text: y[j++] });
  return out;
}

function DiffView({ from, to }: { from: PromptVersion; to: PromptVersion }) {
  const lines = diffLines(`${from.system_prompt ? `[system] ${from.system_prompt}\n` : ""}${from.template}`, `${to.system_prompt ? `[system] ${to.system_prompt}\n` : ""}${to.template}`);
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-ink-850 font-mono text-[0.78rem] leading-relaxed">
      {lines.map((l, i) => (
        <div
          key={i}
          className={clsx(
            "whitespace-pre-wrap px-3",
            l.kind === "add" && "bg-mint-500/10 text-mint-400",
            l.kind === "del" && "bg-coral-500/10 text-coral-400 line-through decoration-coral-400/40",
            l.kind === "same" && "text-fg-muted",
          )}
        >
          <span className="mr-2 select-none text-fg-subtle">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
          {l.text || " "}
        </div>
      ))}
    </div>
  );
}

interface PlaygroundResult {
  output: string;
  error: string | null;
  latency_ms: number;
  simulated: boolean;
  evaluation: Pick<Result, "scores" | "overall" | "failure_category" | "hallucinations"> | null;
}

function Playground({ version }: { version: PromptVersion }) {
  const providers = useApi<ProviderStatus[]>("/providers");
  const datasets = useApi<Dataset[]>("/datasets");
  const [provider, setProvider] = useState("simulator");
  const [model, setModel] = useState("sim-large");
  const [datasetId, setDatasetId] = useState("");
  const items = useApi<{ total: number; items: DatasetItem[] }>(datasetId ? `/datasets/${datasetId}/items?limit=200` : null);
  const [itemId, setItemId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [res, setRes] = useState<PlaygroundResult | null>(null);

  useEffect(() => {
    if (!datasetId && datasets.data?.length) setDatasetId(datasets.data[0].id);
  }, [datasets.data, datasetId]);
  useEffect(() => {
    if (items.data?.items.length) setItemId(items.data.items[0].id);
  }, [items.data]);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      setRes(await post<PlaygroundResult>("/prompts/playground", { template: version.template, system_prompt: version.system_prompt, provider, model, item_id: itemId || null }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const p = providers.data?.find((x) => x.name === provider);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Provider">
          <select className="field" value={provider} onChange={(e) => { setProvider(e.target.value); const np = providers.data?.find((x) => x.name === e.target.value); setModel(np?.models[0] ?? np?.suggested[0] ?? ""); }}>
            {(providers.data ?? []).map((x) => (
              <option key={x.name} value={x.name}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model">
          <input list="pg-models" className="field font-mono text-xs" value={model} onChange={(e) => setModel(e.target.value)} />
          <datalist id="pg-models">
            {Array.from(new Set([...(p?.models ?? []), ...(p?.suggested ?? [])])).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
        <Field label="Dataset">
          <select className="field" value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
            {(datasets.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Test case">
          <select className="field" value={itemId} onChange={(e) => setItemId(e.target.value)}>
            {(items.data?.items ?? []).map((it) => (
              <option key={it.id} value={it.id}>
                {it.position + 1}. {it.input.slice(0, 70)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Button variant="primary" size="sm" onClick={run} loading={busy} disabled={!model || !itemId} icon={<Play className="h-3.5 w-3.5" />}>
        Run on this case
      </Button>
      <ErrorNote error={error} />
      {res ? (
        <div className="space-y-3 rounded-lg border border-line bg-ink-850 p-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-fg-subtle">
            {res.simulated ? <SimBadge /> : null}
            <span>{ms(res.latency_ms)}</span>
            {res.evaluation ? (
              <>
                <span className="flex items-baseline gap-1">
                  overall <ScoreValue value={res.evaluation.overall} className="text-sm" />
                </span>
                <FailureTag category={res.evaluation.failure_category} />
              </>
            ) : null}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">
            {res.error ? <span className="text-coral-400">{res.error}</span> : <HighlightedOutput text={res.output} spans={res.evaluation?.hallucinations ?? []} />}
          </p>
          {res.evaluation ? (
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-xs">
              {Object.entries(res.evaluation.scores)
                .filter(([, v]) => v !== null && v !== undefined)
                .map(([k, v]) => (
                  <span key={k} className="text-fg-muted">
                    {METRIC_LABELS[k] ?? k} <ScoreValue value={v as number} className="ml-1 text-xs" />
                  </span>
                ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function VersionEditor({ prompt, base, onSaved }: { prompt: Prompt; base: PromptVersion | undefined; onSaved: () => void }) {
  const [template, setTemplate] = useState(base?.template ?? "");
  const [system, setSystem] = useState(base?.system_prompt ?? "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const vars = Array.from(new Set(Array.from(template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)).map((m) => m[1])));
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await post(`/prompts/${prompt.id}/versions`, { template, system_prompt: system || null, notes: notes || null });
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <Field label="System prompt" hint="Optional. Sent as the system message.">
        <textarea className="field min-h-[70px] font-mono text-xs" value={system} onChange={(e) => setSystem(e.target.value)} />
      </Field>
      <Field label="Template" hint="Use {{question}}, {{context}}, or any column from your dataset.">
        <textarea className="field min-h-[220px] font-mono text-xs leading-relaxed" value={template} onChange={(e) => setTemplate(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {vars.map((v) => (
          <Badge key={v} tone="violet">
            {`{{${v}}}`}
          </Badge>
        ))}
      </div>
      <Field label="What changed">
        <input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Ask for citations from the context" />
      </Field>
      <ErrorNote error={error} />
      <Button variant="primary" onClick={save} loading={busy} disabled={!template.trim()}>
        Save as v{(prompt.versions.at(-1)?.version ?? 0) + 1}
      </Button>
    </div>
  );
}

function NewPrompt({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("Use only the context to answer.\n\nContext:\n{{context}}\n\nQuestion: {{question}}");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const p = await post<Prompt>("/prompts", { name, description: description || null, tags: [], version: { template } });
      onCreated(p.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <Field label="Name">
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Support answer generator" />
      </Field>
      <Field label="Description">
        <input className="field" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="First version">
        <textarea className="field min-h-[200px] font-mono text-xs" value={template} onChange={(e) => setTemplate(e.target.value)} />
      </Field>
      <ErrorNote error={error} />
      <Button variant="primary" onClick={create} loading={busy} disabled={!name.trim() || !template.trim()}>
        Create prompt
      </Button>
    </div>
  );
}

type Mode = "view" | "diff" | "playground";

export default function PromptsPage() {
  const { data, error, isLoading, mutate } = useApi<Prompt[]>("/prompts");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [drawer, setDrawer] = useState<"new" | "version" | null>(null);

  const prompt = data?.find((p) => p.id === selectedId) ?? data?.[0];
  const versions = useMemo(() => (prompt ? [...prompt.versions].sort((a, b) => b.version - a.version) : []), [prompt]);
  const version = versions.find((v) => v.id === versionId) ?? versions[0];
  const previous = version ? prompt?.versions.find((v) => v.version === version.version - 1) : undefined;

  return (
    <>
      <PageHeader
        title="Prompts"
        description="Versioned prompt templates. Every experiment records exactly which version it ran."
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDrawer("new")}>
            New prompt
          </Button>
        }
      />
      <ErrorNote error={error} />
      {isLoading && !data ? (
        <Skeleton className="h-96" />
      ) : !data?.length ? (
        <Panel>
          <Empty icon={<ScrollText className="h-5 w-5" />} title="No prompts yet" body="Create a prompt template to start testing versions against each other." />
        </Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
          <nav className="panel h-fit p-2" aria-label="Prompts">
            {data.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setSelectedId(p.id);
                  setVersionId(null);
                  setMode("view");
                }}
                className={clsx("w-full cursor-pointer rounded-lg px-3 py-2.5 text-left transition", prompt?.id === p.id ? "bg-ink-700" : "hover:bg-ink-750")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                  {p.best_score != null ? <ScoreValue value={p.best_score} className="text-xs" /> : null}
                </div>
                <p className="mt-0.5 text-2xs text-fg-subtle">
                  {p.versions.length} versions, {p.runs ?? 0} runs
                </p>
              </button>
            ))}
          </nav>

          {prompt && version ? (
            <div className="space-y-4">
              <Panel
                title={prompt.name}
                subtitle={prompt.description}
                actions={
                  <>
                    <Button size="sm" onClick={() => setDrawer("version")} icon={<Plus className="h-3.5 w-3.5" />}>
                      New version
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<FlaskConical className="h-3.5 w-3.5" />}
                      href={`/experiments/new?${prompt.versions.slice(-2).map((v) => `version=${v.id}`).join("&")}`}
                    >
                      Test latest versions
                    </Button>
                  </>
                }
              >
                <div className="flex flex-wrap gap-2">
                  {versions.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setVersionId(v.id)}
                      className={clsx(
                        "cursor-pointer rounded-lg border px-3 py-2 text-left transition",
                        v.id === version.id ? "border-iris-400/60 bg-iris-500/10" : "border-line hover:border-line-strong",
                      )}
                    >
                      <span className="font-display text-sm font-semibold text-fg">v{v.version}</span>
                      <span className="ml-2 text-2xs text-fg-subtle">{relTime(v.created_at)}</span>
                      {v.notes ? <span className="block max-w-[260px] truncate text-xs text-fg-muted">{v.notes}</span> : null}
                    </button>
                  ))}
                </div>
              </Panel>

              <Panel
                title={`Version ${version.version}`}
                actions={
                  <Tabs
                    value={mode}
                    onChange={setMode}
                    items={[
                      { value: "view", label: "Template" },
                      ...(previous ? [{ value: "diff" as Mode, label: `Changes from v${previous.version}` }] : []),
                      { value: "playground", label: "Try it" },
                    ]}
                  />
                }
              >
                {mode === "diff" && previous ? (
                  <DiffView from={previous} to={version} />
                ) : mode === "playground" ? (
                  <Playground key={version.id} version={version} />
                ) : (
                  <div className="space-y-4">
                    {version.system_prompt ? (
                      <div>
                        <p className="label">System prompt</p>
                        <div className="rounded-lg border border-line bg-ink-850 p-3.5">
                          <TemplateView text={version.system_prompt} />
                        </div>
                      </div>
                    ) : null}
                    <div>
                      <p className="label">Template</p>
                      <div className="rounded-lg border border-line bg-ink-850 p-3.5">
                        <TemplateView text={version.template} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-subtle">
                      Variables:
                      {version.variables.map((v) => (
                        <Badge key={v} tone="violet">
                          {v}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
            </div>
          ) : null}
        </div>
      )}

      <Drawer open={drawer === "new"} onClose={() => setDrawer(null)} title="New prompt" width="max-w-xl">
        <NewPrompt
          onCreated={async (id) => {
            await mutate();
            setSelectedId(id);
            setDrawer(null);
          }}
        />
      </Drawer>
      <Drawer open={drawer === "version" && !!prompt} onClose={() => setDrawer(null)} title={`New version of ${prompt?.name ?? ""}`} width="max-w-2xl">
        {prompt ? (
          <VersionEditor
            key={version?.id}
            prompt={prompt}
            base={version}
            onSaved={async () => {
              await mutate();
              setVersionId(null);
              setDrawer(null);
            }}
          />
        ) : null}
      </Drawer>
    </>
  );
}
