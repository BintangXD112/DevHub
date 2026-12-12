"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity as ActivityIcon, ArrowUpRight, Code2, GitCommitHorizontal, GitPullRequest, MessageSquareText, Rocket } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type { Activity } from "@/lib/api/types";
import { timeAgo } from "@/lib/utils";
import { Button, EmptyState, ErrorState, Panel, Skeleton } from "@/components/ui";
import { PageHeading } from "@/components/page-heading";

const kindIcon = (kind: Activity["kind"]) => {
  if (kind === "commit" || kind === "push") return GitCommitHorizontal;
  if (kind === "pull_request" || kind === "issue") return GitPullRequest;
  if (kind === "deployment") return Rocket;
  if (kind === "snippet") return Code2;
  if (kind === "note") return MessageSquareText;
  return ActivityIcon;
};

export default function ActivityPage() {
  const [items, setItems] = useState<Activity[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const cursorRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("all");

  const load = useCallback(async (reset = true) => {
    if (reset) { setLoading(true); cursorRef.current = null; }
    else setMore(true);
    setError("");
    try {
      const data = await api.activity({ limit: 30, type: kind === "all" ? undefined : kind, cursor: reset ? undefined : cursorRef.current ?? undefined });
      setItems(previous => reset ? data.items : [...previous, ...data.items]);
      cursorRef.current = data.next_cursor ?? null;
      setNext(data.next_cursor ?? null);
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : "Unable to load activity.");
    } finally { setLoading(false); setMore(false); }
  }, [kind]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(true), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return <>
    <PageHeading eyebrow="Workspace" title="Activity" description="A chronological view of changes across projects, deployments, and notes." action={<label className="text-xs text-muted">Filter <select aria-label="Filter activity type" className="ml-2 h-9 rounded-md border border-border bg-surface px-2 text-xs" value={kind} onChange={event => setKind(event.target.value)}><option value="all">Everything</option><option value="commit">Commits</option><option value="pull_request">Pull requests</option><option value="issue">Issues</option><option value="deployment">Deployments</option><option value="note">Notes</option><option value="snippet">Snippets</option></select></label>} />
    {error && <div className="mb-4"><ErrorState message={error} retry={() => void load(true)} /></div>}
    <Panel className="max-w-4xl">
      {loading ? <div className="space-y-5 p-5">{[0, 1, 2, 3, 4].map(value => <div key={value} className="flex gap-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1"><Skeleton className="h-3 w-2/3" /><Skeleton className="mt-2 h-3 w-1/3" /></div></div>)}</div> : items.length ? <div className="divide-y divide-border">{items.map((item, index) => {
        const Icon = kindIcon(item.kind);
        const date = new Date(item.occurred_at);
        const showDate = index === 0 || new Date(items[index - 1].occurred_at).toDateString() !== date.toDateString();
        return <div key={item.id}>{showDate && <div className="bg-elevated/45 px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-faint">{Number.isNaN(date.getTime()) ? "Unknown date" : new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(date)}</div>}<div className="flex items-start gap-3 px-4 py-4"><span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-elevated text-muted"><Icon size={15} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-[13px] font-medium">{item.title}</span><span className="rounded bg-elevated px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-faint">{item.kind.replace("_", " ")}</span></div>{item.summary && <p className="mt-1 text-xs leading-5 text-muted">{item.summary}</p>}<div className="mt-1.5 flex flex-wrap gap-x-3 text-[10px] text-faint">{item.project && <Link href={`/projects/${encodeURIComponent(item.project.id)}`} className="text-blue-300/80 hover:text-blue-200">{item.project.name}</Link>}{item.actor && <span>by {item.actor}</span>}<time>{timeAgo(item.occurred_at)}</time></div></div>{item.url?.startsWith("https://") && <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Open activity source" className="text-faint hover:text-foreground"><ArrowUpRight size={15} /></a>}</div></div>;
      })}</div> : <EmptyState icon={<ActivityIcon size={24} />} title="No activity yet" description="Connected GitHub events, deployment updates, notes, and snippets will appear in chronological order." />}
      {next && !loading && <div className="border-t border-border p-3 text-center"><Button variant="ghost" size="sm" disabled={more} onClick={() => void load(false)}>{more ? "Loading…" : "Load older activity"}</Button></div>}
    </Panel>
  </>;
}
