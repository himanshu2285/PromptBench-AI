"use client";

import clsx from "clsx";
import { Ban, Check, Download, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Chart, type PlotData } from "@/components/charts/Plot";
import { PageHeader } from "@/components/layout/PageHeader";
import { ResultDetail, TextBlock } from "@/components/results";
import { Badge, Button, Drawer, Empty, ErrorNote, FailureTag, Panel, SimBadge, Skeleton, StatusBadge, Tabs } from "@/components/ui/primitives";
import { del, post, useApi, type Comparison, type Experiment, type Result, type RunSummary } from "@/lib/api";
import { FAILURE_COLORS, FAILURE_LABELS, METRIC_LABELS, compact, dateTime, ms, pct, scoreHex, seriesColor, usd } from "@/lib/format";

type Row = { key: string; label: string; get: (s: RunSummary) => number | null | undefined; fmt: (v: number | null | undefined) => string; better: "high" | "low"; group: string };

const ROWS: Row[] = [
  { key: "overall", label: "Overall quality", get: (s) => s.overall, fmt: (v) => (v == null ? "–" : v.toFixed(3)), better: "high", group: "Quality" },
  { key: "relevance", label: "Answer relevance", get: (s) => s.relevance, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "groundedness", label: "Groundedness", get: (s) => s.groundedness, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "correctness", label: "Correctness", get: (s) => s.correctness, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "completeness", label: "Completeness", get: (s) => s.completeness, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "similarity", label: "Semantic similarity", get: (s) => s.similarity, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "judge", label: "LLM judge", get: (s) => s.judge, fmt: (v) => pct(v), better: "high", group: "Quality" },
  { key: "pass_rate", label: "Pass rate", get: (s) => s.pass_rate, fmt: (v) => pct(v), better: "high", group: "Reliability" },
  { key: "hallucination_rate", label: "Hallucination rate", get: (s) => s.hallucination_rate, fmt: (v) => pct(v), better: "low", group: "Reliability" },
  { key: "error_rate", label: "API error rate", get: (s) => s.error_rate, fmt: (v) => pct(v), better: "low", group: "Reliability" },
  { key: "latency_mean_ms", label: "Avg latency", get: (s) => s.latency_mean_ms, fmt: ms, better: "low", group: "Performance" },
  { key: "latency_p95_ms", label: "P95 latency", get: (s) => s.latency_p95_ms, fmt: ms, better: "low", group: "Performance" },
  { key: "total_tokens", label: "Tokens", get: (s) => s.total_tokens, fmt: compact, better: "low", group: "Performance" },
  { key: "cost_usd", label: "Estimated cost", get: (s) => s.cost_usd, fmt: usd, better: "low", group: "Performance" },
];

/** The head-to-head table: metrics down the side, variants across the top, winners marked. */
function Scoreboard({ cmp }: { cmp: Comparison }) {
  const runs = cmp.runs;
  const rows = ROWS.filter((r) => runs.some((run) => r.get(run.summary) !== null && r.get(run.summary) !== undefined));
  let lastGroup = "";
  return (
    <div className="panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-52 bg-ink-800 px-5 py-4 text-left align-bottom">
                <span className="font-display text-[0.95rem] font-semibold text-fg">Scoreboard</span>
                <span className="block text-xs font-normal text-fg-subtle">Best value in each row is marked</span>
              </th>
              {runs.map((r, i) => (
                <th key={r.id} className="min-w-[150px] px-4 pb-3 pt-4 text-left align-bottom font-normal">
                  <div className="mb-2 h-1 rounded-full" style={{ background: seriesColor(i) }} />
                  <div className="text-2xs text-fg-subtle">{i === 0 ? "Baseline" : `Variant ${String.fromCharCode(65 + i)}`}</div>
                  <div className="truncate font-display text-sm font-semibold text-fg" title={r.prompt_label}>
                    {r.prompt_label}
                  </div>
                  <div className="flex items-center gap-1.5 truncate font-mono text-2xs text-fg-muted" title={r.model}>
                    {r.model}
                    {r.simulated ? <span className="text-iris-300">sim</span> : null}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const vals = runs.map((r) => row.get(r.summary));
              const defined = vals.filter((v): v is number => v !== null && v !== undefined);
              const bestVal = defined.length > 1 ? (row.better === "high" ? Math.max(...defined) : Math.min(...defined)) : null;
              const tie = bestVal !== null && defined.filter((v) => Math.abs(v - bestVal) < 1e-9).length === defined.length;
              const showGroup = row.group !== lastGroup;
              lastGroup = row.group;
              return (
                <tr key={row.key} className={clsx(showGroup && "border-t border-line")}>
                  <td className="sticky left-0 z-10 bg-ink-800 px-5 py-2.5">
                    {showGroup ? <span className="mb-1 block text-2xs font-medium text-iris-300/80">{row.group}</span> : null}
                    <span className={clsx(row.key === "overall" ? "font-medium text-fg" : "text-fg-muted")}>{row.label}</span>
                  </td>
                  {vals.map((v, i) => {
                    const isBest = !tie && bestVal !== null && v !== null && v !== undefined && Math.abs(v - bestVal) < 1e-9;
                    return (
                      <td key={runs[i].id} className="px-4 py-2.5">
                        <span
                          className={clsx(
                            "num inline-flex items-center gap-1.5 rounded-md px-2 py-0.5",
                            row.key === "overall" ? "font-display text-base font-semibold" : "",
                            isBest ? "bg-iris-500/15 text-fg ring-1 ring-iris-400/40" : "text-fg-muted",
                          )}
                        >
                          {row.fmt(v)}
                          {isBest ? <Check className="h-3 w-3 text-iris-300" aria-label="best" /> : null}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Significance({ cmp }: { cmp: Comparison }) {
  if (!cmp.pairwise.length) return null;
  const label = (id: string) => cmp.runs.find((r) => r.id === id)?.label ?? id;
  return (
    <Panel title="Is the difference real?" subtitle="Paired bootstrap over the same test cases (5,000 resamples). Each variant compared with the baseline.">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {cmp.pairwise.map((p) => {
          const up = p.mean_diff > 0;
          return (
            <div key={p.candidate} className="rounded-lg border border-line bg-ink-850 p-4">
              <p className="truncate text-xs text-fg-subtle" title={label(p.candidate)}>
                {label(p.candidate)}
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className={clsx("num font-display text-2xl font-semibold", up ? "text-mint-400" : "text-coral-400")}>
                  {up ? "+" : ""}
                  {p.mean_diff.toFixed(3)}
                </span>
                <span className="text-xs text-fg-muted">overall vs baseline</span>
              </div>
              <p className="num mt-1 text-xs text-fg-muted">
                95% CI [{p.ci95[0].toFixed(3)}, {p.ci95[1].toFixed(3)}], P(better) {pct(p.prob_b_better, 0)}
              </p>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-ink-700" title={`${p.wins} better, ${p.ties} tied, ${p.losses} worse`}>
                <div className="bg-mint-400" style={{ width: `${(p.wins / p.n) * 100}%` }} />
                <div className="bg-ink-600" style={{ width: `${(p.ties / p.n) * 100}%` }} />
                <div className="bg-coral-400" style={{ width: `${(p.losses / p.n) * 100}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-2xs text-fg-subtle">
                <span>
                  {p.wins} better, {p.ties} tied, {p.losses} worse
                </span>
                {p.significant ? <Badge tone={up ? "success" : "danger"}>Significant</Badge> : <Badge>Not significant</Badge>}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function MetricBars({ cmp }: { cmp: Comparison }) {
  const keys = ["relevance", "groundedness", "correctness", "completeness", "similarity"] as const;
  const data: PlotData[] = cmp.runs.map((r, i) => ({
    type: "bar",
    name: r.label,
    x: keys.map((k) => METRIC_LABELS[k]),
    y: keys.map((k) => r.summary[k] ?? null),
    marker: { color: seriesColor(i), line: { width: 0 } },
    hovertemplate: `<b>${r.label}</b><br>%{x}: %{y:.3f}<extra></extra>`,
  }));
  return <Chart height={290} data={data} layout={{ barmode: "group", bargap: 0.28, bargroupgap: 0.08, yaxis: { range: [0, 1.02], tickformat: ".0%" }, xaxis: { showgrid: false } }} />;
}

function LatencyBox({ cmp }: { cmp: Comparison }) {
  const data: PlotData[] = cmp.runs.map((r, i) => ({
    type: "box",
    name: r.label,
    y: (cmp.latency[r.id] ?? []).map((v) => v / 1000),
    marker: { color: seriesColor(i), size: 4 },
    line: { width: 1.4 },
    fillcolor: `${seriesColor(i)}26`,
    boxpoints: "outliers",
    hovertemplate: "%{y:.2f}s<extra></extra>",
  }));
  return <Chart height={290} data={data} layout={{ yaxis: { title: { text: "seconds" }, rangemode: "tozero" }, xaxis: { showticklabels: false } }} />;
}

function CategoryHeatmap({ cmp }: { cmp: Comparison }) {
  const cats = cmp.categories.map((c) => c.category);
  const z = cats.map((_, ci) => cmp.runs.map((r) => cmp.categories[ci].scores[r.id] ?? null));
  const data: PlotData[] = [
    {
      type: "heatmap",
      x: cmp.runs.map((_, i) => (i === 0 ? "Baseline" : `Variant ${String.fromCharCode(65 + i)}`)),
      y: cats,
      z,
      zmin: 0.3,
      zmax: 1,
      colorscale: [
        [0, "#3B1530"],
        [0.4, "#5B2A86"],
        [0.7, "#7C5CFF"],
        [1, "#5EEAD4"],
      ],
      xgap: 3,
      ygap: 3,
      text: z.map((row) => row.map((v) => (v == null ? "" : v.toFixed(2)))),
      texttemplate: "%{text}",
      textfont: { color: "#E8E9F3", size: 11 },
      hovertemplate: "%{y} · %{x}: %{z:.3f}<extra></extra>",
      colorbar: { thickness: 8, outlinewidth: 0, tickfont: { color: "#6B6E8C", size: 10 } },
    },
  ];
  return <Chart height={Math.max(220, cats.length * 34 + 60)} data={data} layout={{ xaxis: { side: "top", showgrid: false }, yaxis: { showgrid: false, autorange: "reversed" } }} />;
}

function FailureStack({ cmp }: { cmp: Comparison }) {
  const cats = Array.from(new Set(Object.values(cmp.failures).flatMap((f) => Object.keys(f))));
  if (!cats.length) return <Empty title="No failures" body="Every case passed in every variant." />;
  const xs = cmp.runs.map((_, i) => (i === 0 ? "Baseline" : `Variant ${String.fromCharCode(65 + i)}`));
  const data: PlotData[] = cats.map((c) => ({
    type: "bar",
    name: FAILURE_LABELS[c] ?? c,
    x: xs,
    y: cmp.runs.map((r) => cmp.failures[r.id]?.[c] ?? 0),
    marker: { color: FAILURE_COLORS[c] ?? "#9A9CB8" },
    hovertemplate: `${FAILURE_LABELS[c] ?? c}: %{y}<extra></extra>`,
  }));
  return <Chart height={290} data={data} layout={{ barmode: "stack", bargap: 0.45, showlegend: true, legend: { orientation: "h", y: -0.18, x: 0 }, xaxis: { showgrid: false }, yaxis: { title: { text: "failed cases" } } }} />;
}

type CaseFilter = "all" | "failing" | "disagree";

function CaseExplorer({ cmp, onOpen }: { cmp: Comparison; onOpen: (itemId: string) => void }) {
  const [filter, setFilter] = useState<CaseFilter>("all");
  const rows = cmp.matrix.filter((m) =>
    filter === "all" ? true : filter === "failing" ? Object.values(m.cells).some((c) => !c.passed) : m.spread >= 0.3,
  );
  return (
    <Panel
      title="Test cases"
      subtitle="Every case, scored per variant. Open a case to read outputs side by side."
      bodyClassName="px-0 pb-1"
      actions={
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: `All ${cmp.matrix.length}` },
            { value: "failing", label: "Any failure" },
            { value: "disagree", label: "Variants disagree" },
          ]}
        />
      }
    >
      {rows.length === 0 ? (
        <Empty title="No cases match this filter" />
      ) : (
        <div className="max-h-[560px] overflow-auto">
          <table className="table-base">
            <thead className="sticky top-0 z-10 bg-ink-800">
              <tr>
                <th className="w-12 pl-5">#</th>
                <th>Input</th>
                <th>Category</th>
                {cmp.runs.map((r, i) => (
                  <th key={r.id} className="text-center">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(i) }} />
                      {i === 0 ? "Base" : String.fromCharCode(65 + i)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.item_id} onClick={() => onOpen(m.item_id)} className="cursor-pointer hover:bg-ink-750/60">
                  <td className="num pl-5 text-xs text-fg-subtle">{m.position + 1}</td>
                  <td className="max-w-[420px]">
                    <span className="line-clamp-2 text-fg">{m.input}</span>
                  </td>
                  <td>{m.category ? <Badge>{m.category}</Badge> : null}</td>
                  {cmp.runs.map((r) => {
                    const c = m.cells[r.id];
                    return (
                      <td key={r.id} className="text-center">
                        {c ? (
                          <span
                            title={c.failure ? FAILURE_LABELS[c.failure] : "Passed"}
                            className="num inline-flex min-w-[52px] items-center justify-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium"
                            style={{ color: scoreHex(c.overall), background: `${scoreHex(c.overall)}14`, boxShadow: c.passed ? undefined : `inset 0 0 0 1px ${FAILURE_COLORS[c.failure ?? ""] ?? "#FB7185"}66` }}
                          >
                            {c.overall.toFixed(2)}
                            {c.passed ? null : <span className="h-1.5 w-1.5 rounded-full" style={{ background: FAILURE_COLORS[c.failure ?? ""] ?? "#FB7185" }} />}
                          </span>
                        ) : (
                          <span className="text-fg-subtle">–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function CaseDrawer({ experimentId, itemId, cmp, onClose }: { experimentId: string; itemId: string | null; cmp: Comparison; onClose: () => void }) {
  const { data } = useApi<{ total: number; items: Result[] }>(itemId ? `/experiments/${experimentId}/results?item_id=${itemId}&limit=50` : null);
  const [runId, setRunId] = useState<string | null>(null);
  const results = data?.items ?? [];
  const active = results.find((r) => r.run_id === runId) ?? results[0];
  const item = results[0]?.item;
  const runIndex = (id: string) => cmp.runs.findIndex((r) => r.id === id);
  return (
    <Drawer open={!!itemId} onClose={() => { setRunId(null); onClose(); }} title={item ? `Case ${item.external_id ?? ""}` : "Loading case"} width="max-w-4xl">
      {!item ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <TextBlock label="Input">{item.input}</TextBlock>
          <div className="grid gap-4 md:grid-cols-2">
            {item.context ? (
              <TextBlock label="Context given to the model">
                <span className="text-fg-muted">{item.context}</span>
              </TextBlock>
            ) : null}
            {item.reference ? (
              <TextBlock label="Reference answer" tone="reference">
                {item.reference}
              </TextBlock>
            ) : null}
          </div>
          <div>
            <p className="label">Variant</p>
            <div className="flex flex-wrap gap-2">
              {results
                .slice()
                .sort((a, b) => runIndex(a.run_id) - runIndex(b.run_id))
                .map((r) => {
                  const i = runIndex(r.run_id);
                  const on = active?.id === r.id;
                  return (
                    <button
                      key={r.id}
                      onClick={() => setRunId(r.run_id)}
                      className={clsx("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition", on ? "border-iris-400/60 bg-iris-500/10" : "border-line hover:border-line-strong")}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(i) }} />
                      <span className="max-w-[220px] truncate text-fg">{cmp.runs[i]?.label}</span>
                      <span className="num font-semibold" style={{ color: scoreHex(r.overall) }}>
                        {r.overall.toFixed(2)}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
          {active ? <ResultDetail result={active} /> : null}
        </div>
      )}
    </Drawer>
  );
}

export default function ExperimentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const exp = useApi<Experiment>(`/experiments/${id}`, {
    refreshInterval: (d) => (d && (d.status === "running" || d.status === "queued") ? 1500 : 0),
  });
  const done = exp.data && !["running", "queued"].includes(exp.data.status);
  const cmp = useApi<Comparison>(exp.data ? `/experiments/${id}/comparison` : null, {
    refreshInterval: done ? 0 : 3000,
  });
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const e = exp.data;
  const progress = e && e.total_cases ? e.completed_cases / e.total_cases : 0;
  const hasData = useMemo(() => (cmp.data?.runs ?? []).some((r) => (r.summary?.count ?? 0) > 0), [cmp.data]);

  async function act(kind: "cancel" | "rerun" | "delete") {
    setBusy(kind);
    setActionError(null);
    try {
      if (kind === "cancel") await post(`/experiments/${id}/cancel`);
      if (kind === "rerun") {
        const next = await post<Experiment>(`/experiments/${id}/rerun`);
        router.push(`/experiments/${next.id}`);
        return;
      }
      if (kind === "delete") {
        if (!window.confirm("Delete this experiment and all of its results?")) return;
        await del(`/experiments/${id}`);
        router.push("/experiments");
        return;
      }
      await exp.mutate();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  if (exp.error) return <ErrorNote error={exp.error} />;
  if (!e) return <Skeleton className="h-[480px]" />;

  return (
    <>
      <PageHeader
        meta={
          <>
            <Link href="/experiments" className="hover:text-fg-muted">
              Experiments
            </Link>
            <span>/</span>
            <StatusBadge status={e.status} />
            {e.simulated ? <SimBadge /> : null}
          </>
        }
        title={e.name}
        description={
          <>
            {e.description ? <span className="block">{e.description}</span> : null}
            <span className="text-fg-subtle">
              {e.config.sample_count} cases from{" "}
              <Link href={`/datasets/${e.dataset_id}`} className="text-fg-muted underline decoration-line-strong underline-offset-4 hover:text-fg">
                {e.dataset_name}
              </Link>
              , started {dateTime(e.started_at ?? e.created_at)}
              {e.config.judge ? `, judged by ${e.config.judge.model}` : ""}
            </span>
          </>
        }
        actions={
          <>
            {e.status === "running" || e.status === "queued" ? (
              <Button variant="danger" size="sm" icon={<Ban className="h-3.5 w-3.5" />} loading={busy === "cancel"} onClick={() => act("cancel")}>
                Cancel run
              </Button>
            ) : (
              <>
                <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} href={`/api/experiments/${id}/export.csv`}>
                  Export CSV
                </Button>
                <Button size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} loading={busy === "rerun"} onClick={() => act("rerun")}>
                  Run again
                </Button>
                <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} loading={busy === "delete"} onClick={() => act("delete")} aria-label="Delete experiment" />
              </>
            )}
          </>
        }
      />
      <div className="space-y-4">
        <ErrorNote error={actionError} />
        {e.status === "failed" && e.error ? <ErrorNote error={new Error(`Run failed: ${e.error}`)} /> : null}

        {e.status === "running" || e.status === "queued" ? (
          <div className="panel p-5">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-fg-muted">{e.status === "queued" ? "Waiting to start" : "Calling models and scoring answers"}</span>
              <span className="num text-fg">
                {e.completed_cases} / {e.total_cases}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-ink-700">
              <div className="h-full rounded-full bg-brand-gradient transition-[width] duration-700" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        ) : null}

        {!cmp.data ? (
          <Skeleton className="h-[420px]" />
        ) : !hasData ? (
          <Panel>
            <Empty title="No results yet" body="Scores appear here as soon as the first variant finishes." />
          </Panel>
        ) : (
          <>
            <Scoreboard cmp={cmp.data} />
            <Significance cmp={cmp.data} />
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Metrics by variant" subtitle="Mean of each heuristic metric">
                <MetricBars cmp={cmp.data} />
              </Panel>
              <Panel title="Latency distribution" subtitle="Per-call latency, outliers shown">
                <LatencyBox cmp={cmp.data} />
              </Panel>
              <Panel title="Quality by test category" subtitle="Mean overall score. Weak categories show where a prompt needs work.">
                <CategoryHeatmap cmp={cmp.data} />
              </Panel>
              <Panel title="Failure breakdown" subtitle="Failed cases by root cause">
                <FailureStack cmp={cmp.data} />
              </Panel>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-fg-muted">
              {cmp.data.runs.map((r, i) => (
                <span key={r.id} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(i) }} />
                  <span className="text-fg-subtle">{i === 0 ? "Baseline" : `Variant ${String.fromCharCode(65 + i)}`}:</span>
                  {r.label}
                </span>
              ))}
            </div>
            <CaseExplorer cmp={cmp.data} onOpen={setOpenItem} />
            <Panel title="Failures in this experiment" bodyClassName="pb-4">
              <div className="flex flex-wrap gap-2">
                {Object.entries(
                  Object.values(cmp.data.failures).reduce<Record<string, number>>((acc, f) => {
                    Object.entries(f).forEach(([k, v]) => (acc[k] = (acc[k] ?? 0) + v));
                    return acc;
                  }, {}),
                ).map(([k, v]) => (
                  <Link key={k} href={`/failures?experiment=${id}&category=${k}`} className="inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 hover:border-line-strong">
                    <FailureTag category={k} />
                    <span className="num text-sm text-fg">{v}</span>
                  </Link>
                ))}
              </div>
            </Panel>
            <CaseDrawer experimentId={id} itemId={openItem} cmp={cmp.data} onClose={() => setOpenItem(null)} />
          </>
        )}
      </div>
    </>
  );
}
