"use client";

import { ArrowUpRight, FolderGit2, GitBranch, Github, LockKeyhole, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { PageHeading } from "@/components/page-heading";
import { Button, EmptyState, ErrorState, LinkButton, LoadingState, Panel } from "@/components/ui";
import { DeploymentStatus, ProjectStatus } from "@/components/workspace-status";
import { api } from "@/lib/api/client";
import type { Project } from "@/lib/api/types";
import { collectPages } from "@/lib/pagination";
import { useResource } from "@/lib/use-resource";
import { timeAgo } from "@/lib/utils";

export default function ProjectsPage() {
  const [search, setSearch] = useState("");
  const [activity, setActivity] = useState("");
  const [language, setLanguage] = useState("");
  const [deployment, setDeployment] = useState("");
  const [sort, setSort] = useState("recent");
  const [showFilters, setShowFilters] = useState(false);
  const load = useCallback(() => {
    const options = { limit: 100, sort: sort === "name" ? "name" : "updated_at", order: sort === "recent" ? "desc" : "asc" };
    return collectPages(offset => api.projects({ ...options, offset }));
  }, [sort]);
  const projects = useResource(load, "Couldn’t load projects.");
  const all = projects.data ?? [];
  const languages = [...new Set(all.flatMap(item => item.language ? [item.language] : []))].sort();
  const filters = Number(Boolean(activity)) + Number(Boolean(language)) + Number(Boolean(deployment));
  const q = search.trim().toLowerCase();
  const items = all.filter(project =>
    (!q || [project.full_name, project.name, project.description].some(value => value?.toLowerCase().includes(q)))
    && (!activity || project.activity_class === activity)
    && (!language || project.language === language)
    && (!deployment || project.production_state === deployment)
  );

  function clearFilters() {
    setSearch("");
    setActivity("");
    setLanguage("");
    setDeployment("");
  }

  return <>
    <PageHeading title="Projects" description="Browse your repositories and see what changed recently."
      action={<LinkButton href="/settings#github" variant="primary"><Github size={17} aria-hidden="true" /> Import from GitHub</LinkButton>} />
    <Panel className="mb-4 space-y-3 p-4">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[12rem] flex-1">
          <Search size={17} aria-hidden="true" className="absolute top-3 left-3 text-faint" />
          <input type="search" className="field pl-9" aria-label="Search projects" placeholder="Search repositories" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <select aria-label="Sort projects" className="field w-auto flex-1 sm:flex-none" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="recent">Recently updated</option><option value="name">Name A–Z</option><option value="oldest">Oldest update</option>
        </select>
        <Button aria-expanded={showFilters} aria-controls="project-filters" onClick={() => setShowFilters(value => !value)}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters{filters > 0 && <span className="rounded bg-[#eeebff] px-1.5 text-accent">{filters}</span>}
        </Button>
      </div>
      <div id="project-filters" hidden={!showFilters}>
        <div className="grid gap-2 sm:grid-cols-3">
          <select className="field" aria-label="Filter by activity" value={activity} onChange={event => setActivity(event.target.value)}>
            <option value="">All activity levels</option><option value="very_active">Very active</option><option value="active">Active</option><option value="idle">Idle</option><option value="dormant">Dormant</option>
          </select>
          <select className="field" aria-label="Filter by language" value={language} onChange={event => setLanguage(event.target.value)}>
            <option value="">All languages</option>{languages.map(value => <option key={value}>{value}</option>)}
          </select>
          <select className="field" aria-label="Filter by deployment state" value={deployment} onChange={event => setDeployment(event.target.value)}>
            <option value="">All deployment states</option><option value="ready">Ready</option><option value="building">Building</option><option value="error">Failed</option><option value="canceled">Canceled</option><option value="queued">Queued</option>
          </select>
        </div>
      </div>
    </Panel>
    {projects.error ? <ErrorState message={projects.error} retry={projects.refresh} /> :
      projects.loading ? <LoadingState label="Loading repositories" /> :
      !items.length ? <Panel><EmptyState icon={<FolderGit2 size={22} />} title={q || filters ? "No matching repositories" : "No repositories yet"}
        description={q || filters ? "Try a different search or clear your filters." : "Import repositories from GitHub to start tracking your projects."}
        action={q || filters ? <Button onClick={clearFilters}>Clear filters</Button> : <LinkButton href="/settings#github" variant="primary">Import from GitHub</LinkButton>} /></Panel> :
      <>
        <div className="mb-3 flex min-h-8 items-center justify-between text-sm text-muted">
          <p role="status">{items.length.toLocaleString()} {items.length === 1 ? "repository" : "repositories"}</p>
          {(Boolean(q) || filters > 0) && <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">{items.map(project => <li key={project.id}><ProjectCard project={project} /></li>)}</ul>
      </>}
  </>;
}

function ProjectCard({ project }: { project: Project }) {
  return <Link href={`/projects/${encodeURIComponent(project.id)}`} className="group flex h-full flex-col rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-[#b9b0ea] sm:p-5">
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#eeebff] text-[#5142bf]"><FolderGit2 size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold tracking-tight group-hover:text-accent">{project.name}</h2>
        <p className="mt-0.5 truncate text-xs text-faint">{project.full_name}</p>
      </div>
      {project.visibility === "private" && <LockKeyhole size={15} aria-label="Private repository" role="img" className="mt-0.5 shrink-0 text-faint" />}
      <ArrowUpRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-faint group-hover:text-accent" />
    </div>
    {project.description && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{project.description}</p>}
    <div className="mb-3 mt-auto flex flex-wrap items-center gap-2 pt-4"><ProjectStatus value={project.activity_class} />{project.vercel_connected && <DeploymentStatus value={project.production_state} />}</div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs text-faint">
      {project.language && <span className="font-medium text-muted">{project.language}</span>}
      {project.default_branch && <span className="inline-flex min-w-0 items-center gap-1.5"><GitBranch size={13} aria-hidden="true" /><span className="truncate">{project.default_branch}</span></span>}
      {project.last_activity_at && <span className="ml-auto">{timeAgo(project.last_activity_at)}</span>}
    </div>
  </Link>;
}
