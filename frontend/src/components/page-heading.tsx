import type { ReactNode } from "react";

export function PageHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0"><h1 className="text-[clamp(2rem,5vw,2.65rem)] leading-[1.1] font-bold tracking-[-.045em] [overflow-wrap:anywhere]">{title}</h1>
      {description && <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted sm:text-base">{description}</p>}
    </div>
    {action}
  </div>;
}
