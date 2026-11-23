"use client";

import clsx from "clsx";
import { Boxes, Cpu, Database, FlaskConical, GitCompareArrows, LayoutDashboard, ScrollText, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useApi } from "@/lib/api";

import { LogoMark } from "./Logo";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/experiments", label: "Experiments", icon: FlaskConical },
  { href: "/compare", label: "Compare runs", icon: GitCompareArrows },
  { href: "/failures", label: "Failure analysis", icon: TriangleAlert },
];
const LIBRARY = [
  { href: "/prompts", label: "Prompts", icon: ScrollText },
  { href: "/datasets", label: "Datasets", icon: Database },
  { href: "/models", label: "Models", icon: Cpu },
];

function NavLink({ href, label, icon: Icon }: { href: string; label: string; icon: typeof Boxes }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        active ? "bg-ink-700/80 text-fg" : "text-fg-muted hover:bg-ink-750 hover:text-fg",
      )}
    >
      {active ? <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-brand-gradient" /> : null}
      <Icon className={clsx("h-4 w-4", active ? "text-iris-300" : "text-fg-subtle group-hover:text-fg-muted")} />
      {label}
    </Link>
  );
}

export function Sidebar() {
  const { data, error } = useApi<{ status: string }>("/health", { refreshInterval: 30000 });
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-ink-850/70 px-3 py-5 backdrop-blur lg:flex">
      <Link href="/" className="mb-7 flex items-center gap-2.5 px-2">
        <LogoMark />
        <div className="leading-tight">
          <div className="font-display text-[0.95rem] font-semibold">PromptBench</div>
          <div className="text-2xs text-fg-subtle">LLM evaluation lab</div>
        </div>
      </Link>
      <nav className="space-y-0.5" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.href} {...n} />
        ))}
      </nav>
      <p className="mb-2 mt-7 px-3 text-2xs font-medium text-fg-subtle">Library</p>
      <nav className="space-y-0.5" aria-label="Library">
        {LIBRARY.map((n) => (
          <NavLink key={n.href} {...n} />
        ))}
      </nav>
      <div className="mt-auto rounded-lg border border-line bg-ink-800 px-3 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className={clsx("h-2 w-2 rounded-full", data ? "bg-mint-400" : error ? "bg-coral-400" : "bg-amber-400")} />
          <span className="text-fg-muted">{data ? "API connected" : error ? "API unreachable" : "Connecting…"}</span>
        </div>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-line bg-ink-850 px-3 py-2 lg:hidden" aria-label="Main">
      {[...NAV, ...LIBRARY].map((n) => (
        <Link
          key={n.href}
          href={n.href}
          className={clsx(
            "whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs",
            (n.href === "/" ? path === "/" : path.startsWith(n.href)) ? "bg-ink-700 text-fg" : "text-fg-muted",
          )}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}
