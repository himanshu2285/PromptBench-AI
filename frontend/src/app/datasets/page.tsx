"use client";

import clsx from "clsx";
import { Database, FileUp, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Drawer, Empty, ErrorNote, Field, Panel, Skeleton } from "@/components/ui/primitives";
import { post, useApi, type Dataset } from "@/lib/api";
import { relTime } from "@/lib/format";

interface Preview {
  format: string;
  columns: string[];
  mapping: Record<"input" | "context" | "reference" | "category" | "id", string | null>;
  row_count: number;
  preview: Record<string, unknown>[];
  sample: { input: string; context: string | null; reference: string | null; category: string | null }[];
}

const ROLES: { key: keyof Preview["mapping"]; label: string; required?: boolean }[] = [
  { key: "input", label: "Input / question", required: true },
  { key: "context", label: "Context (for groundedness)" },
  { key: "reference", label: "Reference answer" },
  { key: "category", label: "Category" },
  { key: "id", label: "Case ID" },
];

function UploadForm({ onDone }: { onDone: (d: Dataset) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Preview["mapping"] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function load(f: File, map?: Preview["mapping"]) {
    setFile(f);
    setError(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      if (map) fd.append("mapping", JSON.stringify(map));
      const p = await post<Preview>("/datasets/preview", fd);
      setPreview(p);
      setMapping(p.mapping);
      if (!name) setName(f.name.replace(/\.(csv|tsv|jsonl?|ndjson)$/i, "").replace(/[_-]+/g, " "));
    } catch (e) {
      setError(e);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!file || !mapping) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", name);
      if (description) fd.append("description", description);
      fd.append("mapping", JSON.stringify(mapping));
      onDone(await post<Dataset>("/datasets/upload", fd));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) load(f);
        }}
        className={clsx("rounded-xl border border-dashed px-6 py-8 text-center transition", drag ? "border-iris-400 bg-iris-500/10" : "border-line-strong bg-ink-850")}
      >
        <FileUp className="mx-auto h-6 w-6 text-fg-subtle" />
        <p className="mt-2 text-sm text-fg">{file ? file.name : "Drop a CSV, JSON or JSONL file"}</p>
        <p className="mt-1 text-xs text-fg-subtle">Columns like question, context, reference and category are detected automatically. Up to 10 MB.</p>
        <Button size="sm" className="mt-4" onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.tsv,.json,.jsonl,.ndjson"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) load(f);
          }}
        />
      </div>

      <ErrorNote error={error} />

      {preview && mapping ? (
        <>
          <div>
            <p className="label">Column mapping</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {ROLES.map((r) => (
                <Field key={r.key} label={`${r.label}${r.required ? " (required)" : ""}`}>
                  <select
                    className="field"
                    value={mapping[r.key] ?? ""}
                    onChange={(e) => {
                      const next = { ...mapping, [r.key]: e.target.value || null } as Preview["mapping"];
                      setMapping(next);
                      if (file) load(file, next);
                    }}
                  >
                    <option value="">Not used</option>
                    {preview.columns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <p className="mt-2 text-xs text-fg-subtle">
              {preview.row_count} test cases found. Other columns are kept as metadata and can be used as {"{{variables}}"} in prompts. Set a column named answerable to false for questions the context cannot answer.
            </p>
          </div>
          <div>
            <p className="label">First cases</p>
            <ul className="space-y-2">
              {preview.sample.map((s, i) => (
                <li key={i} className="rounded-lg border border-line bg-ink-850 px-3 py-2.5 text-xs">
                  <p className="text-fg">{s.input}</p>
                  {s.reference ? <p className="mt-1 text-mint-400/90">{s.reference}</p> : null}
                  {s.category ? <Badge className="mt-1.5">{s.category}</Badge> : null}
                </li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dataset name">
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Description">
              <input className="field" value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          </div>
          <Button variant="primary" onClick={save} loading={busy} disabled={!name.trim() || !mapping.input} icon={<Upload className="h-4 w-4" />}>
            Save dataset
          </Button>
        </>
      ) : null}
    </div>
  );
}

export default function DatasetsPage() {
  const { data, error, isLoading, mutate } = useApi<Dataset[]>("/datasets");
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Datasets"
        description="Test cases with optional source context and reference answers. Context enables groundedness and hallucination checks; references enable correctness."
        actions={
          <Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => setOpen(true)}>
            Upload dataset
          </Button>
        }
      />
      <ErrorNote error={error} />
      {isLoading && !data ? (
        <Skeleton className="h-64" />
      ) : !data?.length ? (
        <Panel>
          <Empty icon={<Database className="h-5 w-5" />} title="No datasets yet" body="Upload a CSV or JSON file of test cases to get started." />
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((d) => (
            <a key={d.id} href={`/datasets/${d.id}`} className="panel group flex flex-col p-5 transition hover:border-line-strong">
              <div className="flex items-start justify-between gap-3">
                <h2 className="panel-title group-hover:text-iris-300">{d.name}</h2>
                <span className="num font-display text-2xl font-semibold text-fg">{d.item_count}</span>
              </div>
              <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-sm text-fg-muted">{d.description ?? "No description"}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {d.has_context ? <Badge tone="info">Context</Badge> : null}
                {d.has_reference ? <Badge tone="success">References</Badge> : null}
                <Badge>{d.source_format.toUpperCase()}</Badge>
                {d.categories.slice(0, 4).map((c) => (
                  <Badge key={c}>{c}</Badge>
                ))}
                {d.categories.length > 4 ? <Badge>+{d.categories.length - 4}</Badge> : null}
              </div>
              <p className="mt-auto pt-4 text-2xs text-fg-subtle">Added {relTime(d.created_at)}</p>
            </a>
          ))}
        </div>
      )}
      <Drawer open={open} onClose={() => setOpen(false)} title="Upload dataset" width="max-w-2xl">
        <UploadForm
          onDone={async (d) => {
            await mutate();
            setOpen(false);
            window.location.assign(`/datasets/${d.id}`);
          }}
        />
      </Drawer>
    </>
  );
}
