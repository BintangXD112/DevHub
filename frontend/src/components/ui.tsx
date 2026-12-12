import { ArrowUpRight, CircleAlert, CodeXml, LoaderCircle } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "default" | "sm" | "icon";

export function buttonStyles(variant: Variant = "secondary", size: Size = "default", className?: string) {
  return cn(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50",
    variant === "primary" && "bg-accent text-white hover:bg-[#3d36b6]",
    variant === "secondary" && "border border-border bg-white text-foreground hover:bg-elevated",
    variant === "ghost" && "text-muted hover:bg-elevated hover:text-foreground",
    variant === "danger" && "bg-rose-50 text-rose-800 hover:bg-rose-100",
    size === "default" && "min-h-10 px-4 py-2",
    size === "sm" && "min-h-9 px-3 py-1.5 text-[13px]",
    size === "icon" && "size-10",
    className,
  );
}

export function Button({ className, type = "button", variant, size, ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonStyles(variant, size, className)} {...props} />;
}

export function LinkButton({ className, variant, size, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonStyles(variant, size, className)} {...props} />;
}

export function BrandMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-[11px] bg-[#b4a4ff] text-[#221950]", className)}><CodeXml size={21} strokeWidth={2.3} /></span>;
}

export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("min-w-0 rounded-2xl border border-border bg-surface", className)} {...props} />;
}

export function PanelHeading({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
    <div><h2 className="font-semibold tracking-tight">{title}</h2>{detail && <p className="mt-1 text-sm text-muted">{detail}</p>}</div>
    {action}
  </div>;
}

export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-accent hover:underline">{children}<ArrowUpRight size={15} aria-hidden="true" /></Link>;
}

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return <div className="flex min-h-48 flex-col items-center justify-center px-5 py-7 text-center">
    <span className="mb-3 grid size-11 place-items-center rounded-2xl bg-[#efedff] text-accent">{icon}</span>
    <p className="font-semibold tracking-tight">{title}</p>
    <p className="mt-1 max-w-xs text-sm leading-relaxed text-muted">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>;
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
    <CircleAlert size={18} className="shrink-0" aria-hidden="true" />
    <p className="min-w-0 flex-1 text-sm">{message}</p>
    {retry && <Button variant="danger" size="sm" onClick={retry}>Try again</Button>}
  </div>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-xl bg-elevated", className)} />;
}

export function LoadingState({ label = "Loading", className }: { label?: string; className?: string }) {
  return <div role="status" className={cn("flex min-h-36 items-center justify-center gap-2 text-sm text-muted", className)}><LoaderCircle size={17} className="animate-spin text-accent" aria-hidden="true" />{label}</div>;
}

export function MoreRows({ hasMore, loadingMore, moreError, more, label }: {
  hasMore: boolean; loadingMore: boolean; moreError: string; more: () => void; label: string;
}) {
  if (!hasMore) return null;
  return <div className="grid justify-items-center gap-2 border-t border-border p-3">
    {moreError && <p role="alert" className="text-sm text-rose-800">{moreError}</p>}
    <Button size="sm" onClick={more} disabled={loadingMore}>{loadingMore ? "Loading…" : moreError ? "Try again" : label}</Button>
  </div>;
}
