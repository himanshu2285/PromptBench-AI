"use client";

import clsx from "clsx";
import { ArrowLeftRight, GitCompareArrows } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { Chart, type PlotData } from "@/components/charts/Plot";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Empty, ErrorNote, FailureTag, Field, Panel, Skeleton, Tabs } from "@/components/ui/primitives";
import { useApi, type RunComparison, type RunOption, type RunSummary } from "@/lib/api";
import { ms, pct, scoreHex } from "@/lib/format";

function RunSelect({ label, value, options, onChange, color }: { label: string; value: string; options: RunOption[]; onChange: (v: string) => void; color: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, RunOption[]>();
    options.forEach((o) => m.set(o.experiment_name, [...(m.get(o.experiment_name) ?? []), o]));
    return Array.from(m.entries());
  }, [options]);
  return (
    <Field label={label}>
      <div className="relative">
        <span className="absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full" style={{ background: color }} />
        <select className="field pl-8" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select a run</option>
          {groups.map(([exp, runs]) => (
            <optgroup key={exp} label={exp}>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.overall?.toFixed(3) ?? "–"})
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </Field>
  );
}

const DELTAS: { label: string; get: (s: RunSummary) => number | null | undefined; fmt: (v: number) => string; lowerBetter?: boolean; points?: boolean }[] = [
  { label: "Overall quality", get: (s) => s.overall, fmt: (v) => v.toFixed(3) },
  { label: "Pass rate", get: (s) => s.pass_rate, fmt: (v) => pct(v), points: true },
  { label: "Groundedness", get: (s) => s.groundedness, fmt: (v) => pct(v), points: true },
  { label: "Hallucination rate", get: (s) => s.hallucination_rate, fmt: (v) => pct(v), lowerBetter: true, points: true },
  { label: "P95 latency", get: (s) => s.latency_p95_ms, fmt: (v) => ms(v), lowerBetter: true },
];

function CompareView({ data }: { data: RunComparison }) {
  const [view, setView] = useState<"changed" | "regressed" | "fixed" | "all">("changed");
  const rows = data.rows
    .filter((r) =>
      view === "all" ? true : view === "regressed" ? r.a.passed && !r.b.passed : view === "fixed" ? !r.a.passed && r.b.passed : Math.abs(r.delta) >= 0.05,
    )
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

  const scatter: PlotData[] = [
    { type: "scatter", mode: "lines", x: [0, 1], y: [0, 1], line: { color: "#6B6E8C", dash: "dot", width: 1 }, hoverinfo: "skip" },
    {
      type: "scatter",
      mode: "markers",
      x: data.rows.map((r) => r.a.overall),
      y: data.rows.map((r) => r.b.overall),
      text: data.rows.map((r) => r.input.slice(0, 90)),
      marker: { size: 9, color: data.rows.map((r) => (r.delta > 0.02 ? "#34D399" : r.delta < -0.02 ? "#FB7185" : "#9A9CB8")), line: { color: "#11131F", width: 1 }, opacity: 0.9 },
      hovertemplate: "%{text}<br>A %{x:.2f} → B %{y:.2f}<extra></extra>",
    },
  ];

  const s = data.stats;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-5">
        {DELTAS.map((d) => {
          const a = d.get(data.a.summary);
          const b = d.get(data.b.summary);
          const diff = a != null && b != null ? b - a : null;
          const good = diff != null && (d.lowerBetter ? diff < 0 : diff > 0);
          return (
            <div key={d.label} className="bg-ink-800 px-5 py-4">
              <p className="text-xs text-fg-muted">{d.label}</p>
              <p className="num mt-2 font-display text-lg font-semibold text-fg">
                {a != null ? d.fmt(a) : "–"} <ArrowLeftRight className="mx-1 inline h-3.5 w-3.5 text-fg-subtle" /> {b != null ? d.fmt(b) : "–"}
              </p>
              {diff != null ? (
                <p className={clsx("num mt-1 text-xs font-medium", Math.abs(diff) < 1e-6 ? "text-fg-subtle" : good ? "text-mint-400" : "text-coral-400")}>
                  {diff > 0 ? "+" : ""}
                  {d.points ? `${(diff * 100).toFixed(1)} pp` : d.label === "P95 latency" ? ms(diff) : diff.toFixed(3)}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <Panel title="Case by case" subtitle="Each dot is one test case. Above the diagonal, B scored higher.">
          <Chart
            height={330}
            data={scatter}
            layout={{
              xaxis: { range: [-0.02, 1.02], title: { text: "Run A overall" }, zeroline: false },
              yaxis: { range: [-0.02, 1.02], title: { text: "Run B overall" }, zeroline: false },
              margin: { l: 8, r: 8, t: 8, b: 8 },
            }}
          />
        </Panel>
        <Panel title="Verdict" subtitle="Paired bootstrap on per-case overall scores">
          <div className="space-y-5">
            <div>
              <p className={clsx("num font-display text-4xl font-semibold", s.mean_diff > 0 ? "text-mint-400" : s.mean_diff < 0 ? "text-coral-400" : "text-fg")}>
                {s.mean_diff > 0 ? "+" : ""}
                {s.mean_diff.toFixed(3)}
              </p>
              <p className="mt-1 text-sm text-fg-muted">
                Mean change in overall score from A to B across {s.n} shared cases. 95% CI [{s.ci95[0].toFixed(3)}, {s.ci95[1].toFixed(3)}].
              </p>
              <div className="mt-3">
                {s.significant ? (
                  <Badge tone={s.mean_diff > 0 ? "success" : "danger"}>{s.mean_diff > 0 ? "B is reliably better" : "B is reliably worse"}</Badge>
                ) : (
                  <Badge>Difference is within noise; add more cases to decide</Badge>
                )}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              {[
                ["Fixed by B", data.transitions.fixed, "text-mint-400"],
                ["Regressed in B", data.transitions.regressed, "text-coral-400"],
                ["Still failing", data.transitions.still_failing, "text-amber-400"],
                ["Still passing", data.transitions.still_passing, "text-fg-muted"],
              ].map(([k, v, c]) => (
                <div key={k as string} className="rounded-lg border border-line bg-ink-850 px-3.5 py-3">
                  <dt className="text-xs text-fg-subtle">{k}</dt>
                  <dd className={clsx("num mt-1 font-display text-xl font-semibold", c as string)}>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>
      </div>

      <Panel
        title="Where the runs differ"
        subtitle="Sorted by the size of the change"
        actions={
          <Tabs
            value={view}
            onChange={setView}
            items={[
              { value: "changed", label: "Changed" },
              { value: "regressed", label: "Regressed" },
              { value: "fixed", label: "Fixed" },
              { value: "all", label: "All" },
            ]}
          />
        }
      >
        {rows.length === 0 ? (
          <Empty title="No cases in this view" />
        ) : (
          <ul className="space-y-3">
            {rows.slice(0, 40).map((r) => (
              <li key={r.item_id} className="rounded-lg border border-line bg-ink-850 p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <p className="text-sm text-fg">{r.input}</p>
                  <span className={clsx("num shrink-0 font-display text-sm font-semibold", r.delta > 0 ? "text-mint-400" : r.delta < 0 ? "text-coral-400" : "text-fg-subtle")}>
                    {r.delta > 0 ? "+" : ""}
                    {r.delta.toFixed(2)}
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {(["a", "b"] as const).map((k) => (
                    <div key={k} className="rounded-md border border-line bg-ink-800 p-3">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-2xs font-medium text-fg-subtle">Run {k.toUpperCase()}</span>
                        <span className="flex items-center gap-2">
                          <FailureTag category={r[k].failure} />
                          <span className="num text-xs font-semibold" style={{ color: scoreHex(r[k].overall) }}>
                            {r[k].overall.toFixed(2)}
                          </span>
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">{r[k].output || "No output"}</p>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function ComparePageInner() {
  const router = useRouter();
  const params = useSearchParams();
  const a = params.get("a") ?? "";
  const b = params.get("b") ?? "";
  const runs = useApi<RunOption[]>("/runs");
  const runA = runs.data?.find((r) => r.id === a);
  const bOptions = (runs.data ?? []).filter((r) => r.id !== a && (!runA || r.dataset_id === runA.dataset_id));
  const cmp = useApi<RunComparison>(a && b ? `/compare?a=${a}&b=${b}` : null);

  const set = (key: "a" | "b", v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(key, v);
    else next.delete(key);
    if (key === "a") next.delete("b");
    router.replace(`/compare?${next}`);
  };

  return (
    <>
      <PageHeader title="Compare runs" description="Pick any two runs on the same dataset, across experiments, to see which cases improved, which regressed, and whether the change is significant." />
      <div className="panel mb-4 grid gap-4 p-5 md:grid-cols-2">
        <RunSelect label="Run A (before)" value={a} options={runs.data ?? []} onChange={(v) => set("a", v)} color="#9F8CFF" />
        <RunSelect label="Run B (after)" value={b} options={bOptions} onChange={(v) => set("b", v)} color="#38BDF8" />
      </div>
      <ErrorNote error={cmp.error} />
      {!a || !b ? (
        <Panel>
          <Empty icon={<GitCompareArrows className="h-5 w-5" />} title="Choose two runs" body="Run B only lists runs evaluated on the same dataset as run A, so cases line up one to one." />
        </Panel>
      ) : cmp.isLoading || !cmp.data ? (
        <Skeleton className="h-96" />
      ) : (
        <CompareView data={cmp.data} />
      )}
    </>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <ComparePageInner />
    </Suspense>
  );
}
