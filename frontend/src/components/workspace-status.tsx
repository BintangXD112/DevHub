import { Activity, CodeXml, GitCommitHorizontal, GitPullRequest, MessageSquareText, Rocket } from "lucide-react";
import type { ActivityClass, ActivityKind, DeploymentState } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const activityLabels: Record<ActivityClass, string> = {
  very_active: "Very active", active: "Active", idle: "Idle", dormant: "Dormant",
};

const deploymentLabels: Record<DeploymentState, string> = {
  ready: "Ready", building: "Building", error: "Failed", canceled: "Canceled",
  queued: "Queued", initializing: "Starting", unknown: "Unknown",
};

function Status({ label, tone = "neutral" }: { label: string; tone?: "good" | "warning" | "danger" | "info" | "neutral" }) {
  return <span className={cn("inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] leading-none font-semibold",
    tone === "good" && "bg-emerald-50 text-emerald-800",
    tone === "warning" && "bg-amber-50 text-amber-900",
    tone === "danger" && "bg-rose-50 text-rose-800",
    tone === "info" && "bg-indigo-50 text-indigo-800",
    tone === "neutral" && "bg-elevated text-muted"
  )}><span aria-hidden="true" className="size-1.5 rounded-full bg-current" />{label}</span>;
}

export function ProjectStatus({ value }: { value?: ActivityClass | null }) {
  const tone = value === "very_active" ? "good" : value === "active" ? "info" : value === "idle" ? "warning" : "neutral";
  return <Status label={value ? activityLabels[value] : "Unscored"} tone={tone} />;
}

export function DeploymentStatus({ value }: { value?: DeploymentState | null }) {
  const tone = value === "ready" ? "good" : value === "error" ? "danger"
    : value === "building" || value === "queued" || value === "initializing" ? "warning" : "neutral";
  return <Status label={value ? deploymentLabels[value] : "No deployment"} tone={tone} />;
}

const eventKinds = {
  commit: { title: "Commit", icon: GitCommitHorizontal, color: "bg-[#eeedfd] text-[#5142bb]" },
  push: { title: "Push", icon: Activity, color: "bg-[#eeedfd] text-[#5142bb]" },
  pull_request: { title: "Pull request", icon: GitPullRequest, color: "bg-[#e8f1ff] text-[#2454a4]" },
  issue: { title: "Issue", icon: GitPullRequest, color: "bg-amber-50 text-amber-900" },
  note: { title: "Note", icon: MessageSquareText, color: "bg-amber-50 text-amber-900" },
  snippet: { title: "Snippet", icon: CodeXml, color: "bg-[#f4eafe] text-[#7835a0]" },
  deployment: { title: "Deployment", icon: Rocket, color: "bg-emerald-50 text-emerald-800" },
};

export function EventIcon({ kind }: { kind: ActivityKind }) {
  const { icon: Icon, color } = eventKinds[kind];
  return <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-xl", color)}><Icon size={17} strokeWidth={1.9} /></span>;
}

export function eventLabel(kind: ActivityKind) {
  return eventKinds[kind].title;
}
