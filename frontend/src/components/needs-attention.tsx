import Link from "next/link";
import { ArrowRight, Check, CircleAlert } from "lucide-react";
import type { Deployment } from "@/lib/api/types";
import { EmptyState, ErrorState, Panel, PanelHeading, Skeleton } from "@/components/ui";

export function NeedsAttention({ items, loading, error, retry }: { items: Deployment[]; loading: boolean; error: string; retry: () => void }) {
  const failed = items.filter(item => item.state === "error");
  return <Panel className="min-w-0"><PanelHeading title="Needs attention" detail="Items that may need a follow-up"/>{error?<div className="p-4"><ErrorState message={error} retry={retry}/></div>:loading?<div className="space-y-3 p-4"><Skeleton className="h-9"/><Skeleton className="h-9"/></div>:failed.length?<div className="divide-y divide-border">{failed.map(item=><Link key={item.id} href={item.project?.id?`/projects/${encodeURIComponent(item.project.id)}?tab=deployments`:"/activity"} className="flex items-start gap-3 p-4 hover:bg-elevated/50"><span className="mt-0.5 text-red-300"><CircleAlert size={17}/></span><span className="flex-1"><span className="block text-sm font-medium">Deployment failed · {item.project?.name??"Project"}</span><span className="mt-1 block text-xs text-muted">Review the latest failed build.</span></span><ArrowRight size={14} className="text-faint"/></Link>)}</div>:<EmptyState icon={<Check size={21}/>} title="You’re all caught up" description="Failed deployments and sync issues will appear here when connected data needs attention."/>}</Panel>;
}
