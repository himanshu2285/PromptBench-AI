import type { ReactNode } from "react";

export function PageHeader({ title, description, actions, meta }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; meta?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {meta ? <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">{meta}</div> : null}
        <h1 className="text-[1.6rem] font-semibold leading-tight text-fg">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm text-fg-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
