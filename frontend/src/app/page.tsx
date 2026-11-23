"use client";

import clsx from "clsx";
import { CircleCheck, FlaskConical, Info, OctagonAlert, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Chart, type PlotData } from "@/components/charts/Plot";
import { Sparkline } from "@/components/charts/Sparkline";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Delta, Empty, ErrorNote, Panel, ScoreBar, ScoreValue, SimBadge, Skeleton, StatusBadge, Tabs } from "@/components/ui/primitives";
import { useApi, type Dashboard, type Kpi } from "@/lib/api";
import {
  FAILURE_COLORS,
  FAILURE_LABELS,
  METRIC_LABELS,
  compact,
  ms,
  parseDate,
  pct,
  providerLabel,
  relTime,
  score,
  seriesColor,
  usd,
} from "@/lib/format";

type Range = "7" | "14" | "30";

const KPI_DEFS: { key: keyof Dashboard["kpis"]; label: string; color: string; fmt: (v: number | null) => string; inverse?: boolean; points?: boolean }[] = [
  { key: "quality", label: "Average quality", color: "#9F8CFF", fmt: (v) => score(v) },
  { key: "pass_rate", label: "Pass rate", color: "#34D399", fmt: (v) => pct(v), points: true },
  { key: "hallucination_rate", label: "Hallucination rate", color: "#FB7185", fmt: (v) => pct(v), inverse: true, points: true },
  { key: "latency_p95", label: "Latency P95", color: "#F5B841", fmt: (v) => ms(v), inverse: true },
  { key: "evaluations", label: "Evaluations", color: "#38BDF8", fmt: (v) => compact(v) },
  { key: "cost", label: "Estimated cost", color: "#D48BFF", fmt: (v) => usd(v), inverse: true },
];

function KpiStrip({ kpis }: { kpis: Dashboard["kpis"] }) {
  return (
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line shadow-panel md:grid-cols-3 xl:grid-cols-6" aria-label="Key metrics">
      {KPI_DEFS.map((d) => {
        const k: Kpi = kpis[d.key];
        return (
          <div key={d.key} className="flex flex-col gap-2 bg-ink-800 px-5 py-4">
            <span className="text-xs text-fg-muted">{d.label}</span>
            <div className="flex items-end justify-between gap-2">
              <span className="num font-display text-[1.65rem] font-semibold leading-none text-fg">{d.fmt(k.value)}</span>
              <Sparkline values={k.series} color={d.color} width={88} height={28} />
            </div>
            <Delta value={k.delta} inverse={d.inverse} points={d.points} />
          </div>
        );
      })}
    </section>
  );
}

function QualityTrend({ data }: { data: Dashboard }) {
  const traces: PlotData[] = data.trend.map((t, i) => ({
    type: "scatter",
    mode: "lines+markers",
    name: t.model,
    x: t.points.map((p) => p.date),
    y: t.points.map((p) => p.value),
    line: { color: seriesColor(i), width: 2.2, shape: "spline", smoothing: 0.5 },
    marker: { size: 6, color: seriesColor(i), line: { color: "#11131F", width: 1.5 } },
    hovertemplate: `<b>${t.model}</b><br>%{x|%b %d}: %{y:.3f}<extra></extra>`,
  }));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1.5">
        {data.trend.map((t, i) => (
          <span key={t.model} className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
            <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(i) }} />
            {t.model}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
          <span className="w-3 border-t border-dashed border-fg-subtle" />
          Pass threshold 0.70
        </span>
      </div>
      <Chart
        height={270}
        data={traces}
        layout={{
          yaxis: { range: [0.3, 1.02], tickformat: ".2f", dtick: 0.1 },
          xaxis: { type: "date", tickformat: "%b %d", showgrid: false },
          shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 0.7, y1: 0.7, line: { color: "#6B6E8C", width: 1, dash: "dash" } }],
          hovermode: "closest",
        }}
      />
    </>
  );
}

function Breakdown({ data }: { data: Dashboard }) {
  const [tab, setTab] = useState<"failures" | "categories">("failures");
  const rows =
    tab === "failures"
      ? data.failures.map((f) => ({ label: FAILURE_LABELS[f.category] ?? f.category, count: f.count, color: FAILURE_COLORS[f.category] ?? "#9A9CB8" }))
      : data.categories.map((c, i) => ({ label: c.category, count: c.count, color: seriesColor(i) }));
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((a, r) => a + r.count, 0);
  return (
    <Panel
      title={tab === "failures" ? "Why answers fail" : "Evaluations by category"}
      subtitle={tab === "failures" ? `${total} failed evaluations, by root cause` : `${total} evaluations across test categories`}
      actions={<Tabs value={tab} onChange={setTab} items={[{ value: "failures", label: "Failures" }, { value: "categories", label: "Categories" }]} />}
      className="xl:col-span-4"
    >
      {rows.length === 0 ? (
        <Empty title="Nothing failed in this window" body="Failed evaluations are grouped by cause here." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="text-fg-muted">{r.label}</span>
                <span className="num text-fg">{r.count}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-ink-700">
                <div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, background: r.color }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {tab === "failures" && rows.length ? (
        <Link href="/failures" className="mt-4 inline-block text-xs font-medium text-iris-300 hover:text-iris-400">
          Open failure analysis
        </Link>
      ) : null}
    </Panel>
  );
}

function Leaderboard({ data }: { data: Dashboard }) {
  return (
    <Panel title="Model leaderboard" subtitle="Ranked by average quality in this window" className="xl:col-span-7" bodyClassName="px-0 pb-1">
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th className="pl-5">Model</th>
              <th>Quality</th>
              <th>Pass rate</th>
              <th>Hallucination</th>
              <th>P95 latency</th>
              <th className="pr-5 text-right">Cost / 1K tok</th>
            </tr>
          </thead>
          <tbody>
            {data.models.map((m, i) => (
              <tr key={m.model}>
                <td className="pl-5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: seriesColor(i) }} />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-fg">{m.model}</div>
                      <div className="text-2xs text-fg-subtle">
                        {providerLabel(m.provider)}, {m.evaluations} evals
                      </div>
                    </div>
                    {m.simulated ? <SimBadge /> : null}
                  </div>
                </td>
                <td className="w-36">
                  <div className="flex items-center gap-2">
                    <ScoreValue value={m.quality} className="w-9 text-sm" />
                    <ScoreBar value={m.quality} className="w-16" />
                  </div>
                </td>
                <td className="num">{pct(m.pass_rate)}</td>
                <td className={clsx("num", m.hallucination_rate >= 0.2 ? "text-coral-400" : "text-fg-muted")}>{pct(m.hallucination_rate)}</td>
                <td className="num text-fg-muted">{ms(m.latency_p95_ms)}</td>
                <td className="num pr-5 text-right text-fg-muted">{m.cost_per_1k_tokens ? usd(m.cost_per_1k_tokens) : "Free"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function DimensionRadar({ data }: { data: Dashboard }) {
  const dims = ["correctness", "groundedness", "relevance", "completeness", "similarity"];
  const top = data.models.slice(0, 4);
  const traces: PlotData[] = top.map((m, i) => {
    const vals = dims.map((d) => m.dimensions[d] ?? 0);
    return {
      type: "scatterpolar",
      r: [...vals, vals[0]],
      theta: [...dims.map((d) => METRIC_LABELS[d]), METRIC_LABELS[dims[0]]],
      name: m.model,
      fill: "toself",
      fillcolor: `${seriesColor(i)}1A`,
      line: { color: seriesColor(i), width: 1.8 },
      hovertemplate: `<b>${m.model}</b><br>%{theta}: %{r:.2f}<extra></extra>`,
    };
  });
  return (
    <Panel title="Quality by dimension" subtitle="Where each model is strong or weak" className="xl:col-span-5">
      <Chart
        height={300}
        data={traces}
        layout={{
          showlegend: true,
          legend: { orientation: "h", y: -0.08, x: 0.5, xanchor: "center", font: { size: 11, color: "#9A9CB8" } },
          margin: { l: 40, r: 40, t: 16, b: 16 },
          polar: {
            bgcolor: "rgba(0,0,0,0)",
            radialaxis: { range: [0, 1], tickvals: [0.25, 0.5, 0.75, 1], tickfont: { size: 9, color: "#6B6E8C" }, gridcolor: "rgba(148,155,200,0.1)", linecolor: "rgba(0,0,0,0)" },
            angularaxis: { tickfont: { size: 11, color: "#9A9CB8" }, gridcolor: "rgba(148,155,200,0.1)", linecolor: "rgba(148,155,200,0.14)" },
          },
        }}
      />
    </Panel>
  );
}

const alertIcon = {
  critical: <OctagonAlert className="h-4 w-4 text-coral-400" />,
  warning: <TriangleAlert className="h-4 w-4 text-amber-400" />,
  info: <Info className="h-4 w-4 text-sky-400" />,
};

function Alerts({ data }: { data: Dashboard }) {
  return (
    <Panel title="Recent alerts" subtitle="Regressions against the previous run of the same prompt and model" className="xl:col-span-5" bodyClassName="px-2 pb-2">
      {data.alerts.length === 0 ? (
        <Empty icon={<CircleCheck className="h-5 w-5" />} title="No regressions detected" />
      ) : (
        <ul>
          {data.alerts.map((a, i) => (
            <li key={i}>
              <Link href={a.experiment_id ? `/experiments/${a.experiment_id}` : "#"} className="flex gap-3 rounded-lg px-3 py-2.5 hover:bg-ink-750">
                <span className="mt-0.5">{alertIcon[a.level]}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-sm font-medium text-fg">{a.title}</p>
                    <time className="shrink-0 text-2xs text-fg-subtle" dateTime={parseDate(a.at)?.toISOString()}>
                      {relTime(a.at)}
                    </time>
                  </div>
                  <p className="truncate text-xs text-fg-muted">{a.detail}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecentExperiments({ data }: { data: Dashboard }) {
  return (
    <Panel
      title="Recent experiments"
      className="xl:col-span-7"
      bodyClassName="px-2 pb-2"
      actions={
        <Link href="/experiments" className="text-xs font-medium text-iris-300 hover:text-iris-400">
          View all
        </Link>
      }
    >
      <ul>
        {data.recent_experiments.map((e) => (
          <li key={e.id}>
            <Link href={`/experiments/${e.id}`} className="grid grid-cols-[1fr_auto] items-center gap-4 rounded-lg px-3 py-2.5 hover:bg-ink-750 sm:grid-cols-[1fr_180px_auto]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium text-fg">{e.name}</p>
                  {e.simulated ? <SimBadge /> : null}
                </div>
                <p className="truncate text-xs text-fg-subtle">
                  {e.dataset_name} with {e.runs} {e.runs === 1 ? "variant" : "variants"}, {relTime(e.created_at)}
                </p>
              </div>
              <div className="hidden min-w-0 sm:block">
                {e.best_label ? (
                  <>
                    <div className="truncate text-2xs text-fg-subtle">Best: {e.best_label}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <ScoreValue value={e.best_score} className="text-xs" />
                      <ScoreBar value={e.best_score} />
                    </div>
                  </>
                ) : (
                  <ScoreBar value={e.progress} />
                )}
              </div>
              <StatusBadge status={e.status} />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function OverviewPage() {
  const [range, setRange] = useState<Range>("14");
  const [includeSim, setIncludeSim] = useState(true);
  const { data, error, isLoading } = useApi<Dashboard>(`/dashboard?days=${range}&include_simulated=${includeSim}`, { refreshInterval: 15000 });

  return (
    <>
      <PageHeader
        title="Overview"
        description="Quality, reliability, latency and cost across every model and prompt you have evaluated."
        actions={
          <>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
              <input type="checkbox" checked={includeSim} onChange={(e) => setIncludeSim(e.target.checked)} className="accent-iris-500" />
              Include simulated runs
            </label>
            <Tabs
              value={range}
              onChange={setRange}
              items={[
                { value: "7", label: "7 days" },
                { value: "14", label: "14 days" },
                { value: "30", label: "30 days" },
              ]}
            />
            <Button variant="primary" href="/experiments/new" icon={<Plus className="h-4 w-4" />}>
              New experiment
            </Button>
          </>
        }
      />

      <ErrorNote error={error} />

      {isLoading && !data ? (
        <div className="space-y-4">
          <Skeleton className="h-[118px]" />
          <div className="grid gap-4 xl:grid-cols-12">
            <Skeleton className="h-[340px] xl:col-span-8" />
            <Skeleton className="h-[340px] xl:col-span-4" />
          </div>
        </div>
      ) : data && !data.has_data ? (
        <Panel>
          <Empty
            icon={<FlaskConical className="h-5 w-5" />}
            title="No evaluations in this window"
            body="Run an experiment to see quality, latency and failure trends here."
            action={
              <Button variant="primary" href="/experiments/new">
                Create an experiment
              </Button>
            }
          />
        </Panel>
      ) : data ? (
        <div className="space-y-4">
          {data.simulated_share > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-iris-400/20 bg-iris-500/[0.07] px-4 py-2.5 text-sm text-fg-muted">
              <Badge tone="violet">Demo data</Badge>
              {pct(data.simulated_share, 0)} of these evaluations come from the offline simulator.
              <Link href="/models" className="font-medium text-iris-300 hover:text-iris-400">
                Connect Ollama, Gemini or Groq
              </Link>
              to benchmark real models.
            </div>
          ) : null}

          <KpiStrip kpis={data.kpis} />

          <div className="grid gap-4 xl:grid-cols-12">
            <Panel title="Quality over time" subtitle="Daily average of the overall score, per model" className="xl:col-span-8">
              <QualityTrend data={data} />
            </Panel>
            <Breakdown data={data} />
          </div>

          <div className="grid gap-4 xl:grid-cols-12">
            <Leaderboard data={data} />
            <DimensionRadar data={data} />
          </div>

          <div className="grid gap-4 xl:grid-cols-12">
            <RecentExperiments data={data} />
            <Alerts data={data} />
          </div>
        </div>
      ) : null}
    </>
  );
}
