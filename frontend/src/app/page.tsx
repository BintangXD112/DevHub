"use client";

import { Activity, ArrowRight, ArrowUpRight, CircleAlert, CodeXml, FolderGit2, Github, Rocket } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api/client";
import { timeAgo } from "@/lib/utils";
import { useResource } from "@/lib/use-resource";
import { DeploymentStatus, EventIcon, eventLabel, ProjectStatus } from "@/components/workspace-status";
import { EmptyState, ErrorState, LinkButton, Panel, PanelHeading, SectionLink, Skeleton } from "@/components/ui";

const loadProjects = () => api.projects({ limit: 5, sort: "updated_at" });
const loadActivity = () => api.activity({ limit: 5 });
const loadDeployments = () => api.deployments({ limit: 4 });
const loadFailedDeployments = () => api.deployments({ limit: 5, attention: "true" });
const loadSnippets = () => api.snippets({ limit: 4 });

export default function DashboardPage() {
  const summary = useResource(api.dashboard, "Couldn’t load workspace totals.");
  const projects = useResource(loadProjects, "Couldn’t load projects.");
  const activity = useResource(loadActivity, "Couldn’t load recent activity.");
  const deployments = useResource(loadDeployments, "Couldn’t load deployments.");
  const snippets = useResource(loadSnippets, "Couldn’t load snippets.");
  const setup = summary.data?.projects === 0;
  const metrics = [
    { icon: FolderGit2, label: "Tracked projects", value: summary.data?.projects, href: "/projects", color: "bg-[#eeebff] text-[#5142bf]" },
    { icon: Activity, label: "Events in 7 days", value: summary.data?.activity_last_7_days, href: "/activity", color: "bg-[#e5f4fa] text-[#226681]" },
    { icon: Rocket, label: "Failed deployments", value: summary.data?.failed_deployments, href: summary.data?.failed_deployments ? "/#needs-attention" : "/activity?kind=deployment", color: "bg-[#fbeaf0] text-[#a32550]" },
    { icon: CodeXml, label: "Saved snippets", value: summary.data?.snippets, href: "/snippets", color: "bg-[#f6ebff] text-[#7e378d]" },
  ];

  return <>
    <section className="workspace-hero relative flex min-h-[215px] flex-col justify-center overflow-hidden rounded-[22px] px-5 py-8 text-white sm:px-9 lg:min-h-[234px]">
      <span className="orbital-art" aria-hidden="true" />
      <h1 className="max-w-lg text-[clamp(2.25rem,6vw,3.45rem)] leading-[1.02] font-bold tracking-[-.055em]">Workspace overview</h1>
      <p className="mt-3 max-w-[41ch] text-[15px] leading-relaxed text-[#dfdbf3] sm:text-base">
        {setup ? "Import your GitHub repositories to start tracking your work." : "Track repository activity, check deployments, and pick up where you left off."}
      </p>
      <div className="mt-5">
        <LinkButton href={setup ? "/settings#github" : "/projects"} variant="primary" className="bg-[#c7baff] text-[#251856] hover:bg-[#dfd6ff]">
          {setup ? <Github size={17} aria-hidden="true" /> : <FolderGit2 size={17} aria-hidden="true" />}
          {setup ? "Import repositories" : "View projects"} <ArrowRight size={15} aria-hidden="true" />
        </LinkButton>
      </div>
    </section>
    {summary.error ? <div className="mt-4"><ErrorState message={summary.error} retry={summary.refresh} /></div> :
      <div className="my-5 grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        {metrics.map(({ icon: Icon, label, value, href, color }) => <Link key={label} href={href}
          className="group min-w-0 rounded-2xl border border-border bg-surface px-3.5 py-3.5 transition-colors hover:border-[#b6adef] sm:px-5 sm:py-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <span className={`grid size-9 place-items-center rounded-xl ${color}`}><Icon size={18} aria-hidden="true" /></span>
            <ArrowUpRight size={15} aria-hidden="true" className="text-faint group-hover:text-accent" />
          </div>
          {summary.loading ? <Skeleton className="h-8 w-12" /> : <p className="text-[1.85rem] leading-8 font-bold tracking-tight tabular-nums">{value?.toLocaleString() ?? "—"}</p>}
          <p className="mt-1 text-[13px] font-medium text-muted">{label}</p>
        </Link>)}
      </div>}
    {Boolean(summary.data?.failed_deployments) && <DeploymentAttention />}
    <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1.52fr)_minmax(0,1fr)]">
      <Panel>
        <PanelHeading title="Recent projects" action={<SectionLink href="/projects">All projects</SectionLink>} />
        {projects.error ? <div className="p-4"><ErrorState message={projects.error} retry={projects.refresh} /></div>
          : projects.loading ? <LoadingRows />
          : projects.data?.items.length ? <ul className="divide-y divide-border">
            {projects.data.items.map(project => <li key={project.id}><Link href={`/projects/${encodeURIComponent(project.id)}`} className="flex min-h-[66px] items-center gap-3 px-4 py-2.5 hover:bg-canvas sm:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-elevated text-[#554897]"><FolderGit2 size={17} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{project.name}</span><span className="mt-0.5 block truncate text-xs text-faint">{project.full_name}</span></span>
              <ProjectStatus value={project.activity_class} />
              <span className="hidden w-[5.5rem] shrink-0 text-right text-xs text-faint xl:block">{timeAgo(project.last_activity_at)}</span>
              <ArrowUpRight size={15} className="shrink-0 text-faint" aria-hidden="true" />
            </Link></li>)}
          </ul> : <EmptyState icon={<FolderGit2 size={22} />} title="No repositories yet" description="Import your GitHub repositories to track changes in this workspace." action={<LinkButton href="/settings#github" size="sm" variant="primary">Import from GitHub</LinkButton>} />}
      </Panel>
      <Panel>
        <PanelHeading title="Recent activity" action={<SectionLink href="/activity">View timeline</SectionLink>} />
        {activity.error ? <div className="p-4"><ErrorState message={activity.error} retry={activity.refresh} /></div>
          : activity.loading ? <LoadingRows />
          : activity.data?.items.length ? <ul className="divide-y divide-border">
            {activity.data.items.map(item => <li key={item.id} className="flex min-h-[66px] items-start gap-3 px-4 py-3 sm:px-5">
              <EventIcon kind={item.kind} />
              <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm leading-snug font-semibold [overflow-wrap:anywhere]">{item.title}</p>
                <p className="mt-1 truncate text-xs text-faint">{item.project?.name || eventLabel(item.kind)} · {timeAgo(item.occurred_at)}</p></div>
            </li>)}
          </ul> : <EmptyState icon={<Activity size={22} />} title="No activity yet" description="Repository changes and workspace updates will appear here." />}
      </Panel>
      <Panel>
        <PanelHeading title="Deployments" action={<SectionLink href="/activity?kind=deployment&view=deployments">Deployment history</SectionLink>} />
        {deployments.error ? <div className="p-4"><ErrorState message={deployments.error} retry={deployments.refresh} /></div>
          : deployments.loading ? <LoadingRows />
          : deployments.data?.items.length ? <ul className="divide-y divide-border">
            {deployments.data.items.map(item => <li key={item.id} className="flex min-h-14 items-center gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1">
                {item.project ? <Link className="block truncate text-sm font-semibold hover:text-accent" href={`/projects/${item.project.id}?tab=deployments`}>{item.project.name}</Link> : <p className="text-sm font-semibold">{item.project_name || "Deployment"}</p>}
                <p className="mt-0.5 truncate text-xs text-faint">{[item.environment, item.branch, timeAgo(item.created_at)].filter(Boolean).join(" · ")}</p>
              </div>
              <DeploymentStatus value={item.state} />
              {item.url?.startsWith("https://") && <a href={item.url} aria-label="Open deployment" target="_blank" rel="noreferrer" className="rounded p-1 text-faint hover:text-accent"><ArrowUpRight size={16} /></a>}
            </li>)}
          </ul> : <EmptyState icon={<Rocket size={22} />} title="No deployments yet" description="Connect Vercel and sync builds to see deployment results." action={<LinkButton href="/settings#vercel" size="sm">Set up Vercel</LinkButton>} />}
      </Panel>
      <Panel>
        <PanelHeading title="Saved snippets" action={<SectionLink href="/snippets">Browse library</SectionLink>} />
        {snippets.error ? <div className="p-4"><ErrorState message={snippets.error} retry={snippets.refresh} /></div>
          : snippets.loading ? <LoadingRows />
          : snippets.data?.items.length ? <ul className="divide-y divide-border">
            {snippets.data.items.map(snippet => <li key={snippet.id}><Link href={`/snippets?open=${encodeURIComponent(snippet.id)}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-canvas sm:px-5">
              <EventIcon kind="snippet" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{snippet.title}</span><span className="mt-0.5 block truncate text-xs text-faint">{snippet.language}</span></span><ArrowUpRight size={15} aria-hidden="true" className="text-faint" />
            </Link></li>)}
          </ul> : <EmptyState icon={<CodeXml size={22} />} title="No snippets yet" description="Save reusable code for your next project." action={<LinkButton href="/snippets?new=1" size="sm">New snippet</LinkButton>} />}
      </Panel>
    </div>
  </>;
}

function DeploymentAttention() {
  const failures = useResource(loadFailedDeployments, "Couldn’t load failed deployments.");
  return <Panel id="needs-attention" className="scroll-mt-20 border-rose-200">
    <PanelHeading title="Needs attention" action={<CircleAlert size={20} className="text-rose-700" aria-hidden="true" />} />
    {failures.error ? <div className="p-4"><ErrorState message={failures.error} retry={failures.refresh} /></div> :
      failures.loading ? <LoadingRows /> :
      <ul className="divide-y divide-border">
        {failures.data?.items.map(item => <li key={item.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            {item.project ? <Link className="block truncate text-sm font-semibold hover:text-accent" href={`/projects/${item.project.id}?tab=deployments`}>{item.project.name}</Link> :
              <p className="text-sm font-semibold">{item.project_name || "Deployment"}</p>}
            <p className="mt-0.5 truncate text-xs text-muted">{[item.environment, item.branch, timeAgo(item.created_at)].filter(Boolean).join(" · ")}</p>
          </div>
          <DeploymentStatus value={item.state} />
          {item.url?.startsWith("https://") && <a href={item.url} target="_blank" rel="noreferrer" aria-label="Open failed deployment" className="rounded p-1 text-muted hover:text-accent"><ArrowUpRight size={16} /></a>}
        </li>)}
      </ul>}
  </Panel>;
}

function LoadingRows() {
  return <div role="status" className="space-y-3 p-5"><span className="sr-only">Loading data</span>{[1, 2, 3].map(row => <Skeleton className="h-10" key={row} />)}</div>;
}
