"use client";

import clsx from "clsx";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Chart, type PlotData } from "@/components/charts/Plot";
import { PageHeader } from "@/components/layout/PageHeader";
import { HighlightedOutput } from "@/components/results";
import { Badge, Empty, ErrorNote, FailureTag, Panel, SimBadge, Skeleton } from "@/components/ui/primitives";
import { useApi, type FailureReport } from "@/lib/api";
import { FAILURE_COLORS, FAILURE_LABELS, pct, scoreHex } from "@/lib/format";

function Taxonomy({ report, active, onPick }: { report: FailureReport; active: string | null; onPick: (c: string | null) => void }) {
  const total = Math.max(1, report.total_failures);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {report.categories.map((c) => {
        const color = FAILURE_COLORS[c.category] ?? "#9A9CB8";
        const on = active === c.category;
        return (
          <button
            key={c.category}
            onClick={() => onPick(on ? null : c.category)}
            aria-pressed={on}
            className={clsx("panel cursor-pointer p-4 text-left transition", on ? "ring-1" : "hover:border-line-strong")}
            style={on ? { boxShadow: `inset 0 0 0 1px ${color}80`, background: `${color}0D` } : undefined}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium text-fg">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
                {FAILURE_LABELS[c.category] ?? c.category}
              </span>
              <span className="num font-display text-lg font-semibold text-fg">{c.count}</span>
            </div>
            <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-xs text-fg-subtle">{c.description}</p>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink-700">
              <div className="h-full rounded-full" style={{ width: `${(c.count / total) * 100}%`, background: color }} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ModelMatrix({ report }: { report: FailureReport }) {
  const cats = report.categories.map((c) => c.category);
  const data: PlotData[] = cats.map((c) => ({
    type: "bar",
    orientation: "h",
    name: FAILURE_LABELS[c] ?? c,
    y: report.by_model.map((m) => m.model),
    x: report.by_model.map((m) => m.counts[c] ?? 0),
    marker: { color: FAILURE_COLORS[c] ?? "#9A9CB8" },
    hovertemplate: `%{y}<br>${FAILURE_LABELS[c] ?? c}: %{x}<extra></extra>`,
  }));
  return (
    <Chart
      height={Math.max(220, report.by_model.length * 46 + 80)}
      data={data}
      layout={{ barmode: "stack", bargap: 0.4, showlegend: true, legend: { orientation: "h", y: -0.2, x: 0 }, yaxis: { showgrid: false, automargin: true }, xaxis: { title: { text: "failed cases" } } }}
    />
  );
}

function CategoryHeat({ report }: { report: FailureReport }) {
  const cats = report.categories.map((c) => c.category);
  const rows = report.by_item_category;
  const data: PlotData[] = [
    {
      type: "heatmap",
      x: cats.map((c) => FAILURE_LABELS[c] ?? c),
      y: rows.map((r) => r.category),
      z: rows.map((r) => cats.map((c) => r.counts[c] ?? 0)),
      colorscale: [
        [0, "#11131F"],
        [0.3, "#3A2A78"],
        [0.7, "#7C5CFF"],
        [1, "#F0ABFC"],
      ],
      xgap: 3,
      ygap: 3,
      texttemplate: "%{z}",
      textfont: { color: "#E8E9F3", size: 11 },
      hovertemplate: "%{y} cases · %{x}: %{z}<extra></extra>",
      showscale: false,
    },
  ];
  return <Chart height={Math.max(220, rows.length * 34 + 70)} data={data} layout={{ xaxis: { side: "top", showgrid: false, tickangle: -20 }, yaxis: { showgrid: false, autorange: "reversed" } }} />;
}

function FailuresInner() {
  const router = useRouter();
  const params = useSearchParams();
  const experiment = params.get("experiment");
  const category = params.get("category");
  const qs = new URLSearchParams({ limit: "60" });
  if (experiment) qs.set("experiment_id", experiment);
  if (category) qs.set("category", category);
  const { data, error, isLoading } = useApi<FailureReport>(`/failures?${qs}`);

  const pick = (c: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (c) next.set("category", c);
    else next.delete("category");
    router.replace(`/failures?${next}`);
  };

  return (
    <>
      <PageHeader
        title="Failure analysis"
        description="Every failed evaluation is classified by root cause, so you can tell a retrieval problem from a prompt problem from a model problem."
        meta={
          experiment ? (
            <>
              <Badge tone="violet">Filtered to one experiment</Badge>
              <Link href="/failures" className="text-iris-300 hover:text-iris-400">
                Show all experiments
              </Link>
            </>
          ) : undefined
        }
      />
      <ErrorNote error={error} />
      {isLoading && !data ? (
        <Skeleton className="h-96" />
      ) : !data || data.total_failures === 0 ? (
        <Panel>
          <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No failures recorded" body="Failed evaluations will be grouped and explained here once you run experiments." />
        </Panel>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-fg-muted">
            <span className="num font-display text-lg font-semibold text-fg">{data.total_failures}</span> of {data.total_results} evaluations failed (
            {pct(data.total_failures / Math.max(1, data.total_results))}). Select a cause to filter the examples.
          </p>
          <Taxonomy report={data} active={category} onPick={pick} />

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Failures by model" subtitle="Which models fail, and how">
              <ModelMatrix report={data} />
            </Panel>
            <Panel title="Failures by test category" subtitle="Clusters point to dataset or retrieval gaps">
              <CategoryHeat report={data} />
            </Panel>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_1.6fr]">
            <Panel title="Hardest test cases" subtitle="Cases that fail across the most runs">
              <ol className="space-y-2">
                {data.hardest_cases.map((h) => (
                  <li key={h.item_id} className="rounded-lg border border-line bg-ink-850 px-3.5 py-3">
                    <p className="line-clamp-2 text-sm text-fg">{h.input}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <FailureTag category={h.top_failure} />
                      {h.category ? <Badge>{h.category}</Badge> : null}
                      <span className="num ml-auto text-xs text-fg-subtle">failed in {h.failures} runs</span>
                    </div>
                  </li>
                ))}
              </ol>
            </Panel>

            <Panel title={category ? `${FAILURE_LABELS[category] ?? category} examples` : "Recent failed answers"} subtitle="Unsupported claims are underlined in the model output">
              <ul className="space-y-3">
                {data.examples.map((ex) => (
                  <li key={ex.result_id} className="rounded-lg border border-line bg-ink-850 p-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <FailureTag category={ex.category} />
                      <span className="font-mono text-2xs text-fg-muted">{ex.model}</span>
                      {ex.simulated ? <SimBadge /> : null}
                      <span className="num ml-auto text-xs font-semibold" style={{ color: scoreHex(ex.overall) }}>
                        {ex.overall.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-fg">{ex.input}</p>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <div>
                        <p className="label">Model output</p>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-muted">
                          {ex.error ? <span className="text-coral-400">{ex.error}</span> : <HighlightedOutput text={ex.output} spans={ex.hallucinations} />}
                        </p>
                      </div>
                      <div>
                        <p className="label">Reference</p>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-mint-400/90">{ex.reference ?? "None"}</p>
                      </div>
                    </div>
                    {ex.reasons.length ? (
                      <ul className="mt-3 space-y-1 border-t border-line pt-3">
                        {ex.reasons.slice(0, 3).map((r, i) => (
                          <li key={i} className="text-xs text-fg-subtle">
                            {r}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <Link href={`/experiments/${ex.experiment_id}`} className="mt-3 inline-block text-xs text-iris-300 hover:text-iris-400">
                      {ex.experiment_name}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

export default function FailuresPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <FailuresInner />
    </Suspense>
  );
}
