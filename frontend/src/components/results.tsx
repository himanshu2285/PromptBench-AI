"use client";

import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { FailureTag, ScoreBar, ScoreValue } from "@/components/ui/primitives";
import type { HallucinationSpan, Result } from "@/lib/api";
import { METRIC_LABELS, ms, usd } from "@/lib/format";

/** Renders model output with unsupported / contradicting sentences highlighted inline. */
export function HighlightedOutput({ text, spans }: { text: string | null; spans: HallucinationSpan[] }) {
  if (!text) return <span className="italic text-fg-subtle">No output</span>;
  const marks = spans
    .map((s) => ({ ...s, at: text.indexOf(s.text) }))
    .filter((s) => s.at >= 0)
    .sort((a, b) => a.at - b.at);
  const parts: ReactNode[] = [];
  let cursor = 0;
  marks.forEach((m, i) => {
    if (m.at < cursor) return;
    parts.push(text.slice(cursor, m.at));
    parts.push(
      <mark key={i} className="mark-hallucination" title={`${m.reason} (support ${m.support.toFixed(2)})`}>
        {m.text}
      </mark>,
    );
    cursor = m.at + m.text.length;
  });
  parts.push(text.slice(cursor));
  return <>{parts}</>;
}

export function TextBlock({ label, children, mono = false, tone }: { label: string; children: ReactNode; mono?: boolean; tone?: "reference" }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div
        className={
          "whitespace-pre-wrap rounded-lg border px-3.5 py-3 text-sm leading-relaxed " +
          (tone === "reference" ? "border-mint-400/20 bg-mint-500/[0.05] text-fg" : "border-line bg-ink-800 text-fg") +
          (mono ? " font-mono text-[0.8rem]" : "")
        }
      >
        {children}
      </div>
    </div>
  );
}

export function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-line">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-xs font-medium text-fg-muted hover:text-fg">
        {title}
        <ChevronDown className={"h-4 w-4 transition-transform " + (open ? "rotate-180" : "")} />
      </button>
      {open ? <div className="border-t border-line px-3.5 py-3">{children}</div> : null}
    </div>
  );
}

const METRIC_ORDER = ["correctness", "groundedness", "relevance", "completeness", "similarity", "judge"] as const;

export function ResultDetail({ result }: { result: Result }) {
  const judge = result.details?.judge as { rationale?: string } | undefined;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2">
          <span className="text-xs text-fg-muted">Overall</span>
          <ScoreValue value={result.overall} className="text-2xl" />
        </div>
        <FailureTag category={result.failure_category} />
        <span className="ml-auto flex gap-4 text-xs text-fg-subtle">
          <span>{ms(result.latency_ms)}</span>
          <span className="num">
            {result.prompt_tokens ?? "–"} in / {result.completion_tokens ?? "–"} out
          </span>
          <span>{usd(result.cost_usd)}</span>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border border-line bg-ink-800 p-3.5 sm:grid-cols-3">
        {METRIC_ORDER.filter((k) => result.scores[k] !== undefined && result.scores[k] !== null).map((k) => (
          <div key={k}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="text-fg-muted">{METRIC_LABELS[k]}</span>
              <ScoreValue value={result.scores[k]} className="text-xs" />
            </div>
            <ScoreBar value={result.scores[k]} />
          </div>
        ))}
      </div>

      <TextBlock label="Model output">
        {result.error ? <span className="text-coral-400">{result.error}</span> : <HighlightedOutput text={result.output} spans={result.hallucinations} />}
      </TextBlock>

      {result.failure_reasons.length ? (
        <div>
          <p className="label">Why it was flagged</p>
          <ul className="space-y-1.5">
            {result.failure_reasons.map((r, i) => (
              <li key={i} className="flex gap-2 text-sm text-fg-muted">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-coral-400" />
                {r}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {judge?.rationale ? <TextBlock label="Judge rationale">{judge.rationale}</TextBlock> : null}

      <Collapsible title="Rendered prompt sent to the model">
        <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-fg-muted">{result.rendered_prompt}</pre>
      </Collapsible>
    </div>
  );
}
