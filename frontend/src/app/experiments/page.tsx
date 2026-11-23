"use client";

import { FlaskConical, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Empty, ErrorNote, Panel, ScoreBar, ScoreValue, SimBadge, Skeleton, StatusBadge, Tabs } from "@/components/ui/primitives";
import { useApi, type Experiment } from "@/lib/api";
import { pct, relTime } from "@/lib/format";

type Filter = "all" | "running" | "completed" | "failed";

function best(e: Experiment) {
  return e.runs.reduce<Experiment["runs"][number] | null>(
    (acc, r) => ((r.summary?.overall ?? -1) > (acc?.summary?.overall ?? -1) ? r : acc),
    null,
  );
}

export default function ExperimentsPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const qs = new URLSearchParams({ limit: "100" });
  if (filter !== "all") qs.set("status", filter);
  if (search.trim()) qs.set("search", search.trim());
  const { data, error, isLoading } = useApi<{ total: number; items: Experiment[] }>(`/experiments?${qs}`, {
    refreshInterval: (d) => (d?.items.some((e) => e.status === "running" || e.status === "queued") ? 2000 : 0),
  });

  return (
    <>
      <PageHeader
        title="Experiments"
        description="Each experiment runs every selected prompt version against every selected model on one dataset."
        actions={
          <Button variant="primary" href="/experiments/new" icon={<Plus className="h-4 w-4" />}>
            New experiment
          </Button>
        }
      />
      <Panel
        title={`${data?.total ?? 0} experiments`}
        actions={
          <>
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" className="field h-8 w-56 pl-8 text-xs" aria-label="Search experiments" />
            </div>
            <Tabs
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "All" },
                { value: "running", label: "Running" },
                { value: "completed", label: "Completed" },
                { value: "failed", label: "Failed" },
              ]}
            />
          </>
        }
        bodyClassName="px-0 pb-1"
      >
        <div className="px-5">
          <ErrorNote error={error} />
        </div>
        {isLoading && !data ? (
          <div className="space-y-2 px-5 pb-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <Empty
            icon={<FlaskConical className="h-5 w-5" />}
            title="No experiments match"
            body="Start one by picking a dataset, two prompt versions and the models to compare."
            action={
              <Button variant="primary" href="/experiments/new">
                New experiment
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="pl-5">Experiment</th>
                  <th>Dataset</th>
                  <th>Variants</th>
                  <th>Best variant</th>
                  <th>Pass rate</th>
                  <th>Status</th>
                  <th className="pr-5 text-right">Started</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((e) => {
                  const b = best(e);
                  return (
                    <tr key={e.id} className="hover:bg-ink-750/60">
                      <td className="max-w-[340px] pl-5">
                        <Link href={`/experiments/${e.id}`} className="block">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium text-fg hover:text-iris-300">{e.name}</span>
                            {e.simulated ? <SimBadge /> : null}
                          </span>
                          {e.description ? <span className="block truncate text-xs text-fg-subtle">{e.description}</span> : null}
                        </Link>
                      </td>
                      <td className="text-fg-muted">{e.dataset_name}</td>
                      <td className="num text-fg-muted">{e.runs.length}</td>
                      <td className="min-w-[200px]">
                        {e.status === "running" || e.status === "queued" ? (
                          <div className="flex items-center gap-2">
                            <ScoreBar value={e.total_cases ? e.completed_cases / e.total_cases : 0} className="w-28" />
                            <span className="num text-xs text-fg-subtle">
                              {e.completed_cases}/{e.total_cases}
                            </span>
                          </div>
                        ) : b ? (
                          <div className="flex items-center gap-2">
                            <ScoreValue value={b.summary.overall} className="text-sm" />
                            <span className="truncate text-xs text-fg-muted">{b.label}</span>
                          </div>
                        ) : (
                          <span className="text-fg-subtle">–</span>
                        )}
                      </td>
                      <td className="num text-fg-muted">{b ? pct(b.summary.pass_rate) : "–"}</td>
                      <td>
                        <StatusBadge status={e.status} />
                      </td>
                      <td className="pr-5 text-right text-xs text-fg-subtle">{relTime(e.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
