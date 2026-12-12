"use client";

import { Activity as ActivityIcon, ArrowUpRight, Rocket } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { PageHeading } from "@/components/page-heading";
import { Button, EmptyState, ErrorState, LoadingState, MoreRows, Panel, PanelHeading } from "@/components/ui";
import { DeploymentStatus, EventIcon, eventLabel } from "@/components/workspace-status";
import { api } from "@/lib/api/client";
import type { Activity, ActivityKind } from "@/lib/api/types";
import { usePagedResource } from "@/lib/use-paged-resource";
import { useResource } from "@/lib/use-resource";
import { cn, shortDate } from "@/lib/utils";

const filters: { name: string; kind: ActivityKind | "" }[] = [
  { name: "All activity", kind: "" }, { name: "Commits", kind: "commit" }, { name: "Pull requests", kind: "pull_request" },
  { name: "Issues", kind: "issue" }, { name: "Deployments", kind: "deployment" }, { name: "Notes", kind: "note" }, { name: "Snippets", kind: "snippet" },
];

export default function ActivityPage() {
  return <Suspense fallback={<LoadingState label="Loading activity" />}><ActivityContent /></Suspense>;
}

function ActivityContent() {
  const pathname = usePathname();
  const params = useSearchParams();
  const kind = filters.find(filter => filter.kind === params.get("kind"))?.kind ?? "";
  const showDeployments = kind === "deployment" && params.get("view") === "deployments";
  return <>
    <PageHeading title="Activity" description="A timeline of repository changes, deployments, and updates across your workspace." />
    <nav aria-label="Filter activity" className="mb-5 flex flex-wrap gap-2">
      {filters.map(filter => <Link key={filter.name} href={filter.kind ? `${pathname}?kind=${filter.kind}` : pathname} scroll={false}
        aria-current={kind === filter.kind ? "page" : undefined}
        className={cn("inline-flex min-h-10 items-center rounded-xl border px-3 text-sm font-semibold", kind === filter.kind ? "border-[#c9c0fc] bg-[#eeeaff] text-accent" : "border-border bg-white text-muted hover:bg-elevated")}>
        {filter.name}
      </Link>)}
    </nav>
    {kind === "deployment" && <nav aria-label="Deployment views" className="mb-4 flex gap-4 text-sm">
      <Link className={!showDeployments ? "font-semibold text-accent underline" : "text-muted hover:underline"} href="/activity?kind=deployment" aria-current={!showDeployments ? "page" : undefined}>Events</Link>
      <Link className={showDeployments ? "font-semibold text-accent underline" : "text-muted hover:underline"} href="/activity?kind=deployment&view=deployments" aria-current={showDeployments ? "page" : undefined}>Build history</Link>
    </nav>}
    {showDeployments ? <DeploymentHistory /> : <Timeline key={kind} kind={kind} />}
  </>;
}

const loadDeployments = (offset?: string) => api.deployments({ limit: 24, offset });

function DeploymentHistory() {
  const state = usePagedResource(loadDeployments, "Couldn’t load deployments.");
  return <Panel className="max-w-5xl">
    <PanelHeading title="Deployment history" />
    {state.error ? <div className="p-4"><ErrorState message={state.error} retry={state.refresh} /></div> :
      state.loading ? <LoadingState label="Loading deployments" /> :
      state.items.length ? <ul className="divide-y divide-border">{state.items.map(item => <li key={item.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
        <EventIcon kind="deployment" />
        <div className="min-w-0 flex-1">
          {item.project ? <Link href={`/projects/${item.project.id}?tab=deployments`} className="block truncate text-sm font-semibold hover:text-accent">{item.project.name}</Link> :
            <p className="truncate text-sm font-semibold">{item.project_name || "Deployment"}</p>}
          <p className="mt-0.5 truncate text-xs text-muted">{[item.environment, item.branch, shortDate(item.created_at)].filter(Boolean).join(" · ")}</p>
        </div>
        <DeploymentStatus value={item.state} />
        {item.url?.startsWith("https://") && <a href={item.url} target="_blank" rel="noreferrer" aria-label="Open deployment" className="rounded p-1 text-muted hover:text-accent"><ArrowUpRight size={17} /></a>}
      </li>)}</ul> :
      <EmptyState icon={<Rocket size={22} />} title="No deployments yet" description="Sync Vercel from Settings to import build history." />}
    <MoreRows {...state} label="Load more deployments" />
  </Panel>;
}

function Timeline({ kind }: { kind: ActivityKind | "" }) {
  const load = useCallback(() => api.activity({ type: kind || undefined, limit: 24 }), [kind]);
  const page = useResource(load, "Couldn’t load activity.");
  const [extra, setExtra] = useState<Activity[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = cursor === undefined ? page.data?.next_cursor : cursor;
  const unique = new Map<string, Activity>();
  for (const item of [...(page.data?.items ?? []), ...extra]) unique.set(item.id, item);
  const groups = new Map<string, Activity[]>();
  for (const item of unique.values()) {
    const day = shortDate(item.occurred_at);
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }

  async function more() {
    if (!next || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.activity({ type: kind || undefined, limit: 24, cursor: next });
      setExtra(previous => [...previous, ...result.items]);
      setCursor(result.next_cursor ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t load more activity.");
    } finally {
      setBusy(false);
    }
  }

  if (page.error) return <ErrorState message={page.error} retry={page.refresh} />;
  if (page.loading) return <LoadingState label="Loading activity" />;
  if (!groups.size) return <Panel><EmptyState icon={<ActivityIcon size={23} />} title={kind ? "No matching activity" : "No activity yet"}
    description={kind ? "Choose another filter to see more events." : "Events appear here after you import repositories or make changes in the workspace."} /></Panel>;

  return <div className="grid max-w-5xl gap-4">
    {[...groups].map(([day, items]) => <Panel key={day}>
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold sm:px-6">{day}</h2>
      <ul className="divide-y divide-border">{items.map(item => <li key={item.id} className="flex items-start gap-3 px-4 py-4 sm:px-6">
        <EventIcon kind={item.kind} />
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed font-semibold [overflow-wrap:anywhere]">{item.title}</p>
          <p className="mt-0.5 text-xs text-muted">{eventLabel(item.kind)}{item.project && <> · <Link className="font-medium text-accent hover:underline" href={`/projects/${item.project.id}`}>{item.project.name}</Link></>}</p>
          {item.summary && <p className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{item.summary}</p>}
        </div>
        {item.url?.startsWith("https://") && <a href={item.url} aria-label="Open activity source" target="_blank" rel="noreferrer" className="shrink-0 rounded-md p-2 text-muted hover:bg-elevated"><ArrowUpRight size={17} /></a>}
      </li>)}</ul>
    </Panel>)}
    {error && <ErrorState message={error} retry={more} />}
    {next && !error && <Button onClick={() => void more()} disabled={busy} className="justify-self-center">{busy ? "Loading…" : "Load more activity"}</Button>}
  </div>;
}
