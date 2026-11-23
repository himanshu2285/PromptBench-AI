"use client";

import clsx from "clsx";
import { ExternalLink, RefreshCw, Zap } from "lucide-react";
import { useState } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, ErrorNote, Skeleton } from "@/components/ui/primitives";
import { post, useApi, type ProviderStatus } from "@/lib/api";
import { ms } from "@/lib/format";

const SETUP: Record<string, string> = {
  ollama: "Install Ollama, then run `ollama pull llama3.2` (and `ollama pull nomic-embed-text` for embeddings). In Docker, set OLLAMA_BASE_URL=http://host.docker.internal:11434.",
  gemini: "Create a free key in Google AI Studio and set GEMINI_API_KEY in .env.",
  groq: "Create a free key in the Groq console and set GROQ_API_KEY in .env.",
  openrouter: "Create a key and set OPENROUTER_API_KEY. Models ending in :free cost nothing.",
  openai: "Set OPENAI_API_KEY in .env. Paid usage.",
  local_openai: "Start LM Studio's or vLLM's server and set LOCAL_OPENAI_BASE_URL.",
  simulator: "Always available. Produces deterministic answers with injected errors so you can try the whole workflow without any model.",
};

function statusOf(p: ProviderStatus): { tone: "success" | "warning" | "danger" | "neutral" | "violet"; text: string } {
  if (p.kind === "simulated") return { tone: "violet", text: "Ready" };
  if (!p.configured) return { tone: "neutral", text: "Not configured" };
  if (p.reachable) return { tone: "success", text: `Connected, ${p.models.length} models` };
  return { tone: "danger", text: "Unreachable" };
}

function ProviderCard({ p }: { p: ProviderStatus }) {
  const [model, setModel] = useState(p.models[0] ?? p.suggested[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; output: string; error: string | null; latency_ms: number } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const st = statusOf(p);
  const usable = p.kind === "simulated" || p.configured;

  async function test() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await post<{ ok: boolean; output: string; error: string | null; latency_ms: number }>("/providers/test", { provider: p.name, model }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={clsx("panel flex flex-col p-5", !usable && "opacity-80")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="panel-title">{p.label}</h2>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Badge tone={st.tone}>{st.text}</Badge>
            {p.free ? <Badge tone="info">Free option</Badge> : <Badge>Paid</Badge>}
            {p.kind === "local" ? <Badge>Runs locally</Badge> : null}
            {p.supports_embeddings ? <Badge>Embeddings</Badge> : null}
          </div>
        </div>
        {p.docs ? (
          <a href={p.docs} target="_blank" rel="noreferrer" className="rounded-md p-1.5 text-fg-subtle hover:bg-ink-750 hover:text-fg" aria-label={`${p.label} documentation`}>
            <ExternalLink className="h-4 w-4" />
          </a>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-fg-muted">{SETUP[p.name]}</p>
      {p.error ? <p className="mt-2 line-clamp-2 font-mono text-2xs text-coral-400">{p.error}</p> : null}
      {p.models.length ? (
        <div className="mt-3 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {p.models.slice(0, 30).map((m) => (
            <button key={m} onClick={() => setModel(m)} className="cursor-pointer rounded border border-line px-1.5 py-0.5 font-mono text-2xs text-fg-muted hover:border-line-strong hover:text-fg">
              {m}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-auto flex gap-2 pt-4">
        <input className="field h-8 flex-1 font-mono text-xs" value={model} onChange={(e) => setModel(e.target.value)} aria-label={`${p.label} model`} placeholder="model name" />
        <Button size="sm" onClick={test} loading={busy} disabled={!usable || !model} icon={<Zap className="h-3.5 w-3.5" />}>
          Test
        </Button>
      </div>
      {result ? (
        <p className={clsx("mt-2 text-xs", result.ok ? "text-mint-400" : "text-coral-400")}>
          {result.ok ? `Replied "${result.output.trim().slice(0, 60)}" in ${ms(result.latency_ms)}` : result.error}
        </p>
      ) : null}
      <div className="mt-2">
        <ErrorNote error={error} />
      </div>
    </section>
  );
}

export default function ModelsPage() {
  const { data, error, isLoading, mutate, isValidating } = useApi<ProviderStatus[]>("/providers");
  return (
    <>
      <PageHeader
        title="Models"
        description="Providers PromptBench can call. Keys are read from the server's environment and never sent to the browser."
        actions={
          <Button size="sm" icon={<RefreshCw className={clsx("h-3.5 w-3.5", isValidating && "animate-spin")} />} onClick={() => mutate()}>
            Check again
          </Button>
        }
      />
      <ErrorNote error={error} />
      {isLoading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data?.map((p) => (
            <ProviderCard key={p.name} p={p} />
          ))}
        </div>
      )}
    </>
  );
}
