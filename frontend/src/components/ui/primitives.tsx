"use client";

import clsx from "clsx";
import { LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";

import type { ExperimentStatus } from "@/lib/api";
import { FAILURE_COLORS, FAILURE_LABELS, scoreHex, scoreTone } from "@/lib/format";

/* ------------------------------------------------------------------ Button */
type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-brand-gradient text-white shadow-glow hover:brightness-110 disabled:opacity-50",
  secondary: "border border-line bg-ink-750 text-fg hover:border-line-strong hover:bg-ink-700 disabled:opacity-50",
  ghost: "text-fg-muted hover:bg-ink-750 hover:text-fg disabled:opacity-40",
  danger: "border border-coral-400/30 bg-coral-500/10 text-coral-400 hover:bg-coral-500/20",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
  href?: string;
}

export function Button({ variant = "secondary", size = "md", loading, icon, href, className, children, ...rest }: ButtonProps) {
  const cls = clsx(
    "inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition disabled:cursor-not-allowed",
    size === "sm" ? "h-8 px-3 text-xs" : "h-9 px-4 text-sm",
    variants[variant],
    className,
  );
  const content = (
    <>
      {loading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </>
  );
  if (href && (href.startsWith("/api/") || href.startsWith("http"))) {
    // Downloads and external links must not go through client-side routing.
    return (
      <a href={href} className={cls} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
        {content}
      </a>
    );
  }
  if (href) {
    return (
      <Link href={href} className={cls}>
        {content}
      </Link>
    );
  }
  return (
    <button {...rest} className={cls} disabled={loading || rest.disabled}>
      {content}
    </button>
  );
}

/* ------------------------------------------------------------------- Badge */
type Tone = "neutral" | "violet" | "success" | "warning" | "danger" | "info";
const tones: Record<Tone, string> = {
  neutral: "border-line bg-ink-750 text-fg-muted",
  violet: "border-iris-400/30 bg-iris-500/10 text-iris-300",
  success: "border-mint-400/30 bg-mint-500/10 text-mint-400",
  warning: "border-amber-400/30 bg-amber-400/10 text-amber-400",
  danger: "border-coral-400/30 bg-coral-500/10 text-coral-400",
  info: "border-sky-400/30 bg-sky-400/10 text-sky-400",
};

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

export function SimBadge() {
  return (
    <Badge tone="violet" title="Produced by the offline simulator, not a real language model">
      Simulated
    </Badge>
  );
}

const statusTone: Record<ExperimentStatus, Tone> = {
  queued: "neutral",
  running: "info",
  completed: "success",
  failed: "danger",
  cancelled: "warning",
};

export function StatusBadge({ status }: { status: ExperimentStatus }) {
  return (
    <Badge tone={statusTone[status]}>
      {status === "running" ? (
        <span className="relative mr-0.5 flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-sky-400" />
        </span>
      ) : null}
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

export function FailureTag({ category }: { category: string | null | undefined }) {
  if (!category) return <Badge tone="success">Passed</Badge>;
  const color = FAILURE_COLORS[category] ?? "#9A9CB8";
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-2xs font-medium"
      style={{ color, borderColor: `${color}40`, background: `${color}14` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {FAILURE_LABELS[category] ?? category}
    </span>
  );
}

/* ------------------------------------------------------------------- Scores */
export function ScoreValue({ value, className }: { value: number | null | undefined; className?: string }) {
  return <span className={clsx("num font-display font-semibold", scoreTone(value), className)}>{value == null ? "–" : value.toFixed(2)}</span>;
}

export function ScoreBar({ value, className }: { value: number | null | undefined; className?: string }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <div className={clsx("h-1.5 w-full overflow-hidden rounded-full bg-ink-600/70", className)}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${v * 100}%`, background: scoreHex(value) }} />
    </div>
  );
}

/* ------------------------------------------------------------- Panel & misc */
export function Panel({ title, subtitle, actions, children, className, bodyClassName }: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={clsx("panel", className)}>
      {(title || actions) && (
        <header className="panel-head">
          <div className="min-w-0">
            {title ? <h2 className="panel-title">{title}</h2> : null}
            {subtitle ? <p className="panel-sub mt-0.5">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      )}
      <div className={clsx("px-5 pb-5", !title && !actions && "pt-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={clsx("relative overflow-hidden rounded-lg bg-ink-750", className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.04] to-transparent" />
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon ? <div className="mb-1 grid h-10 w-10 place-items-center rounded-xl border border-line bg-ink-750 text-fg-muted">{icon}</div> : null}
      <p className="font-display text-sm font-semibold text-fg">{title}</p>
      {body ? <p className="max-w-sm text-sm text-fg-muted">{body}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="rounded-lg border border-coral-400/30 bg-coral-500/10 px-3 py-2 text-sm text-coral-400">
      {msg.includes("Failed to fetch") || msg.startsWith("50") ? "The API is not reachable. Check that the backend is running on port 8000." : msg}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="inline-flex rounded-lg border border-line bg-ink-850 p-0.5">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={clsx(
            "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition",
            value === it.value ? "bg-ink-700 text-fg shadow-sm" : "text-fg-subtle hover:text-fg-muted",
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Drawer({ open, onClose, title, children, width = "max-w-3xl" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className={clsx("relative flex h-full w-full flex-col border-l border-line bg-ink-850 shadow-2xl animate-draw-in", width)}>
        <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0 font-display text-base font-semibold">{title}</div>
          <button onClick={onClose} className="cursor-pointer rounded-md p-1.5 text-fg-muted hover:bg-ink-750 hover:text-fg" aria-label="Close panel">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function Delta({ value, inverse = false, points = false }: { value: number | null | undefined; inverse?: boolean; points?: boolean }) {
  if (value === null || value === undefined || Number.isNaN(value)) return <span className="text-xs text-fg-subtle">no prior period</span>;
  const good = inverse ? value < 0 : value > 0;
  const flat = Math.abs(value) < 0.0005;
  const text = points ? `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)} pp` : `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
  return (
    <span className={clsx("num text-xs font-medium", flat ? "text-fg-subtle" : good ? "text-mint-400" : "text-coral-400")}>
      {text}
      <span className="ml-1 font-normal text-fg-subtle">vs prior</span>
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-2xs text-fg-subtle">{hint}</span> : null}
    </label>
  );
}
