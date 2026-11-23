"use client";

import { FlaskConical, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Fragment, useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Empty, ErrorNote, Panel, Skeleton } from "@/components/ui/primitives";
import { del, useApi, type DatasetDetail, type DatasetItem } from "@/lib/api";
import { seriesColor } from "@/lib/format";

const PAGE = 25;

export default function DatasetPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const ds = useApi<DatasetDetail>(`/datasets/${id}`);
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [delError, setDelError] = useState<unknown>(null);
  const qs = new URLSearchParams({ offset: String(page * PAGE), limit: String(PAGE) });
  if (category) qs.set("category", category);
  if (search.trim()) qs.set("search", search.trim());
  const items = useApi<{ total: number; items: DatasetItem[] }>(`/datasets/${id}/items?${qs}`, { keepPreviousData: true });

  if (ds.error) return <ErrorNote error={ds.error} />;
  if (!ds.data) return <Skeleton className="h-96" />;
  const d = ds.data;
  const cats = Object.entries(d.stats.categories).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...cats.map((c) => c[1]));
  const pages = Math.ceil((items.data?.total ?? 0) / PAGE);

  async function remove() {
    if (!window.confirm(`Delete "${d.name}"?`)) return;
    try {
      await del(`/datasets/${id}`);
      router.push("/datasets");
    } catch (e) {
      setDelError(e);
    }
  }

  return (
    <>
      <PageHeader
        meta={
          <Link href="/datasets" className="hover:text-fg-muted">
            Datasets
          </Link>
        }
        title={d.name}
        description={d.description}
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={remove}>
              Delete
            </Button>
            <Button size="sm" variant="primary" icon={<FlaskConical className="h-3.5 w-3.5" />} href={`/experiments/new?dataset=${d.id}`}>
              Run an experiment
            </Button>
          </>
        }
      />
      <ErrorNote error={delError} />
      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-5">
        {[
          ["Test cases", d.item_count],
          ["With context", d.stats.with_context],
          ["With reference", d.stats.with_reference],
          ["Unanswerable", d.stats.unanswerable],
          ["Experiments", d.stats.experiments],
        ].map(([k, v]) => (
          <div key={k} className="bg-ink-800 px-5 py-4">
            <p className="text-xs text-fg-muted">{k}</p>
            <p className="num mt-1.5 font-display text-2xl font-semibold text-fg">{v}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[280px_1fr]">
        <Panel title="Categories" subtitle="Click to filter">
          <ul className="space-y-2.5">
            {cats.map(([c, n], i) => (
              <li key={c}>
                <button
                  onClick={() => {
                    setCategory(category === c ? "" : c);
                    setPage(0);
                  }}
                  className={"w-full cursor-pointer text-left " + (category && category !== c ? "opacity-50" : "")}
                >
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="text-fg-muted">{c}</span>
                    <span className="num text-fg">{n}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-ink-700">
                    <div className="h-full rounded-full" style={{ width: `${(n / maxCat) * 100}%`, background: seriesColor(i) }} />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title={`${items.data?.total ?? 0} cases${category ? ` in ${category}` : ""}`}
          actions={
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search inputs"
                aria-label="Search inputs"
                className="field h-8 w-56 pl-8 text-xs"
              />
            </div>
          }
          bodyClassName="px-0 pb-2"
        >
          {items.data && items.data.items.length === 0 ? (
            <Empty title="No cases match" />
          ) : (
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-14 pl-5">#</th>
                  <th>Input</th>
                  <th>Reference</th>
                  <th className="pr-5">Category</th>
                </tr>
              </thead>
              <tbody>
                {items.data?.items.map((it) => (
                  <Fragment key={it.id}>
                    <tr onClick={() => setOpen(open === it.id ? null : it.id)} className="cursor-pointer hover:bg-ink-750/60">
                      <td className="num pl-5 text-xs text-fg-subtle">{it.external_id ?? it.position + 1}</td>
                      <td className="max-w-[380px]">
                        <span className="line-clamp-2 text-fg">{it.input}</span>
                      </td>
                      <td className="max-w-[320px]">
                        <span className="line-clamp-2 text-fg-muted">{it.reference ?? "–"}</span>
                      </td>
                      <td className="pr-5">
                        <div className="flex flex-wrap gap-1">
                          {it.category ? <Badge>{it.category}</Badge> : null}
                          {it.meta?.answerable === false ? <Badge tone="warning">Unanswerable</Badge> : null}
                        </div>
                      </td>
                    </tr>
                    {open === it.id && it.context ? (
                      <tr>
                        <td />
                        <td colSpan={3} className="pb-4 pr-5">
                          <p className="label">Context</p>
                          <p className="rounded-lg border border-line bg-ink-850 p-3 text-sm leading-relaxed text-fg-muted">{it.context}</p>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
          {pages > 1 ? (
            <div className="flex items-center justify-between px-5 pt-3 text-xs text-fg-subtle">
              <span>
                Page {page + 1} of {pages}
              </span>
              <div className="flex gap-2">
                <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </Panel>
      </div>
    </>
  );
}
