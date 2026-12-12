"use client";

import { Activity, ArrowLeft, ArrowUpRight, CodeXml, FileText, GitBranch, GitCommitHorizontal, Github, Rocket } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { PageHeading } from "@/components/page-heading";
import { Button, buttonStyles, EmptyState, ErrorState, LinkButton, LoadingState, MoreRows, Panel, PanelHeading } from "@/components/ui";
import { DeploymentStatus, EventIcon, eventLabel, ProjectStatus } from "@/components/workspace-status";
import { api } from "@/lib/api/client";
import type { Deployment, ProjectDetail, ProjectNote } from "@/lib/api/types";
import { collectPages } from "@/lib/pagination";
import { usePagedResource } from "@/lib/use-paged-resource";
import { useResource } from "@/lib/use-resource";
import { cn, shortDate } from "@/lib/utils";

const sections = ["overview", "activity", "commits", "deployments", "notes", "issues", "settings"] as const;
type Section = (typeof sections)[number];
const loadVercelProjects = () => collectPages(offset => api.vercelProjects({ limit: 100, offset }));

export default function ProjectPage() {
  return <Suspense fallback={<LoadingState label="Opening project" />}><ProjectContent /></Suspense>;
}

function ProjectContent() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const section: Section = sections.find(item => item === search.get("tab")) ?? "overview";
  const load = useCallback(() => api.project(id), [id]);
  const resource = useResource(load, "Couldn’t load this project.");
  const project = resource.data;
  const projectHref = `/projects/${encodeURIComponent(id)}`;
  const githubUrl = project?.html_url?.startsWith("https://") ? project.html_url : undefined;

  return <>
    <Link href="/projects" className="mb-4 inline-flex min-h-8 items-center gap-2 rounded text-sm font-semibold text-accent hover:underline"><ArrowLeft size={16} aria-hidden="true" /> All projects</Link>
    {resource.error ? <ErrorState message={resource.error} retry={resource.refresh} /> :
      !project || project.id !== id ? <LoadingState label="Opening project" /> : <>
        <div className="mb-4 rounded-2xl border border-border bg-white p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2"><ProjectStatus value={project.activity_class} />
            {project.vercel_connected && <DeploymentStatus value={project.production_state} />}
            {project.visibility && <span className="rounded-full bg-elevated px-2.5 py-1 text-xs font-semibold text-muted capitalize">{project.visibility}</span>}
          </div>
          <div className="[&>div]:mb-0">
            <PageHeading title={project.name} description={project.full_name !== project.name ? project.full_name : undefined} action={
              <div className="flex flex-wrap gap-2">
                <LinkButton size="sm" href={`/snippets?project=${encodeURIComponent(id)}`}><CodeXml size={17} aria-hidden="true" /> Snippets</LinkButton>
                {githubUrl && <a className={buttonStyles("secondary", "sm")} href={githubUrl} target="_blank" rel="noreferrer"><Github size={16} aria-hidden="true" /> GitHub <ArrowUpRight size={14} aria-hidden="true" /></a>}
              </div>
            } />
          </div>
          {project.description && <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{project.description}</p>}
        </div>
        <nav aria-label="Project sections" className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-border bg-white p-1.5">
          {sections.map(tab => <Link key={tab} href={tab === "overview" ? projectHref : `${projectHref}?tab=${tab}`} scroll={false}
            aria-current={section === tab ? "page" : undefined}
            className={cn("inline-flex min-h-10 shrink-0 items-center rounded-lg px-3 text-sm font-semibold capitalize", section === tab ? "bg-[#eeebff] text-accent" : "text-muted hover:bg-canvas")}>
            {tab}
          </Link>)}
        </nav>
        {section === "overview" && <Overview key={id} project={project} />}
        {section === "activity" && <ProjectActivity key={id} id={id} />}
        {section === "commits" && <Commits key={id} id={id} />}
        {section === "deployments" && <ProjectDeployments key={id} id={id} />}
        {section === "notes" && <Notes key={id} id={id} targetId={search.get("note")} />}
        {section === "issues" && <Panel><PanelHeading title="GitHub issues and pull requests" />
          <div className="flex flex-wrap gap-2 p-4 sm:p-5">{githubUrl ? <>
            <a href={`${githubUrl.replace(/\/$/, "")}/issues`} className={buttonStyles()} target="_blank" rel="noreferrer">View issues <ArrowUpRight size={16} aria-hidden="true" /></a>
            <a href={`${githubUrl.replace(/\/$/, "")}/pulls`} className={buttonStyles()} target="_blank" rel="noreferrer">View pull requests <ArrowUpRight size={16} aria-hidden="true" /></a>
          </> : <p className="text-sm text-muted">This project has no GitHub repository link.</p>}</div>
        </Panel>}
        {section === "settings" && <Mapping key={id} id={id} refresh={resource.refresh} />}
      </>}
  </>;
}

function Overview({ project }: { project: ProjectDetail }) {
  const score = project.activity_score;
  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
    <div className="grid gap-4">
      <Panel>
        <PanelHeading title="Activity score" action={<ProjectStatus value={project.activity_class} />} />
        <div className="p-5">
          <p className="text-4xl font-bold tracking-tight tabular-nums">{score ?? "—"}<span className="ml-1 text-sm font-medium text-muted">/ 100</span></p>
          {score != null && <progress aria-label="Activity score" value={score} max={100} className="mt-3 block h-2 w-full accent-accent" />}
          <p className="mt-3 text-sm text-muted">Last activity {project.last_activity_at ? shortDate(project.last_activity_at) : "—"}</p>
        </div>
      </Panel>
      <Panel>
        <PanelHeading title="Repository" />
        <dl className="grid grid-cols-[minmax(100px,1fr)_minmax(0,1.1fr)] gap-x-3 gap-y-3 p-5 text-sm">
          <dt className="text-muted">Default branch</dt><dd className="flex items-center gap-2 [overflow-wrap:anywhere]"><GitBranch size={16} aria-hidden="true" />{project.default_branch || "—"}</dd>
          <dt className="text-muted">Language</dt><dd>{project.language || "—"}</dd>
          <dt className="text-muted">GitHub</dt><dd>{project.github_connected ? "Connected" : "Disconnected"}</dd>
          <dt className="text-muted">Vercel project</dt><dd>{project.vercel_connected ? "Linked" : "Not linked"}</dd>
          {project.open_issues_count != null && <><dt className="text-muted">Open issues</dt><dd>{project.open_issues_count}</dd></>}
        </dl>
      </Panel>
    </div>
    <ProjectDeployments id={project.id} overview />
  </div>;
}

function ProjectDeployments({ id, overview = false }: { id: string; overview?: boolean }) {
  const load = useCallback((offset?: string) => api.projectDeployments(id, { limit: overview ? 5 : 30, offset }), [id, overview]);
  const state = usePagedResource(load, "Couldn’t load deployments.");
  return <Panel>
    <PanelHeading title={overview ? "Recent deployments" : "Deployment history"}
      action={overview && <LinkButton href={`/projects/${encodeURIComponent(id)}?tab=deployments`} size="sm">View history</LinkButton>} />
    {state.error ? <div className="p-4"><ErrorState message={state.error} retry={state.refresh} /></div> :
      state.loading ? <LoadingState label="Loading deployments" /> :
      state.items.length ? <ul className="divide-y divide-border">{state.items.map(item => <DeploymentRow key={item.id} item={item} />)}</ul> :
      <EmptyState icon={<Rocket size={22} />} title="No deployments yet" description="Link a Vercel project to bring its deployment history here."
        action={<LinkButton href={`/projects/${encodeURIComponent(id)}?tab=settings`} size="sm">Link a Vercel project</LinkButton>} />}
    {!overview && <MoreRows {...state} label="Load more deployments" />}
  </Panel>;
}

function DeploymentRow({ item }: { item: Deployment }) {
  return <li className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-elevated text-accent"><Rocket size={17} aria-hidden="true" /></span>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold capitalize">{item.environment || "Deployment"}</p>
      <p className="mt-0.5 truncate text-xs text-muted">{[item.branch, item.commit_sha?.slice(0, 7), shortDate(item.created_at)].filter(Boolean).join(" · ")}</p></div>
    <DeploymentStatus value={item.state} />
    {item.url?.startsWith("https://") && <a href={item.url} target="_blank" rel="noreferrer" aria-label="Open deployment" className="rounded p-1 text-muted hover:text-accent"><ArrowUpRight size={17} /></a>}
  </li>;
}

function ProjectActivity({ id }: { id: string }) {
  const load = useCallback((offset?: string) => api.projectActivity(id, { limit: 30, offset }), [id]);
  const state = usePagedResource(load, "Couldn’t load project activity.");
  return <Panel>
    <PanelHeading title="Project activity" />
    {state.error ? <div className="p-4"><ErrorState message={state.error} retry={state.refresh} /></div> :
      state.loading ? <LoadingState label="Loading project activity" /> :
      state.items.length ? <ul className="divide-y divide-border">{state.items.map(item => <li key={item.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
        <EventIcon kind={item.kind} /><div className="min-w-0 flex-1"><p className="text-sm font-semibold [overflow-wrap:anywhere]">{item.title}</p>
          <p className="mt-1 text-xs text-muted">{eventLabel(item.kind)} · {shortDate(item.occurred_at)}</p>
          {item.summary && <p className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{item.summary}</p>}</div>
        {item.url?.startsWith("https://") && <a href={item.url} target="_blank" rel="noreferrer" aria-label="Open event source" className="rounded p-1 text-muted hover:text-accent"><ArrowUpRight size={17} /></a>}
      </li>)}</ul> : <EmptyState icon={<Activity size={22} />} title="No project activity yet" description="Events from this repository will appear after sync." />}
    <MoreRows {...state} label="Load more activity" />
  </Panel>;
}

function Commits({ id }: { id: string }) {
  const load = useCallback((offset?: string) => api.projectCommits(id, { limit: 30, offset }), [id]);
  const state = usePagedResource(load, "Couldn’t load commits.");
  return <Panel>
    <PanelHeading title="Recent commits" />
    {state.error ? <div className="p-4"><ErrorState message={state.error} retry={state.refresh} /></div> :
      state.loading ? <LoadingState label="Loading commits" /> :
      state.items.length ? <ul className="divide-y divide-border">{state.items.map(item => <li key={item.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
        <EventIcon kind="commit" /><div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{item.message}</p>
          <p className="mt-1 text-xs text-muted">{[item.author, shortDate(item.committed_at)].filter(Boolean).join(" · ")}</p></div>
        {item.url?.startsWith("https://") ? <a href={item.url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 rounded p-1 font-mono text-xs text-accent hover:underline">{item.sha.slice(0, 7)} <ArrowUpRight size={15} aria-hidden="true" /></a> :
          <code className="text-xs text-muted">{item.sha.slice(0, 7)}</code>}
      </li>)}</ul> : <EmptyState icon={<GitCommitHorizontal size={22} />} title="No commits yet" description="Sync the linked GitHub repository to import commits." />}
    <MoreRows {...state} label="Load more commits" />
  </Panel>;
}

function Notes({ id, targetId }: { id: string; targetId: string | null }) {
  const load = useCallback((offset?: string) => api.projectNotes(id, { limit: 30, offset }), [id]);
  const state = usePagedResource(load, "Couldn’t load project notes.");
  const loadTarget = useCallback(async () => targetId
    ? (await api.projectNotes(id, { note_id: targetId, limit: 1 })).items[0]
    : undefined, [id, targetId]);
  const target = useResource(loadTarget, "Couldn’t locate that note.");
  const notes = target.data?.id === targetId && !state.items.some(note => note.id === targetId)
    ? [target.data, ...state.items] : state.items;
  const [editing, setEditing] = useState<ProjectNote | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    if (!state.data && !target.data) return;
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith("note-")) document.getElementById(anchor)?.scrollIntoView({ block: "center" });
  }, [state.data, target.data, targetId]);

  function reset() { setTitle(""); setBody(""); setEditing(null); }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !body.trim() || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      if (editing) await api.updateNote(editing.id, title.trim(), body.trim());
      else await api.createNote(id, { title: title.trim(), body: body.trim() });
      setMessage(editing ? "Note updated." : "Note saved.");
      reset();
      await Promise.all([state.refresh(), target.refresh()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save the note.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(note: ProjectNote) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await api.deleteNote(note.id);
      if (editing?.id === note.id) reset();
      setConfirmDelete(null);
      setMessage("Note deleted.");
      await Promise.all([state.refresh(), target.refresh()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t delete the note.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(260px,.75fr)_minmax(0,1fr)]">
    <Panel>
      <PanelHeading title={editing ? "Edit note" : "New note"} />
      <form className="grid gap-3 p-4 sm:p-5" onSubmit={save}>
        <label className="grid gap-1.5 text-sm font-medium">Title<input id="note-title" className="field" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Note<textarea aria-label="Note" className="field min-h-34 resize-y" required maxLength={100000} value={body} onChange={event => setBody(event.target.value)} /></label>
        {error && <ErrorState message={error} />}
        {message && <p role="status" className="text-sm text-indigo-900">{message}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={busy || !title.trim() || !body.trim()}>{busy ? "Working…" : "Save note"}</Button>
          {editing && <Button disabled={busy} onClick={reset}>Cancel</Button>}</div>
      </form>
    </Panel>
    <Panel>
      <PanelHeading title="Project notes" />
      {state.error ? <div className="p-4"><ErrorState message={state.error} retry={state.refresh} /></div> :
        state.loading ? <LoadingState label="Loading notes" /> :
        notes.length ? <ul className="divide-y divide-border">{notes.map(note => <li key={note.id} id={`note-${note.id}`} className="scroll-mt-20 p-4 target:bg-indigo-50 sm:p-5">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{note.title}</h3>
          <p className="mt-1 text-xs text-muted">{shortDate(note.updated_at)}</p>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{note.body}</p>
          {confirmDelete === note.id ? <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-rose-900">Delete this note?</p>
            <Button size="sm" onClick={() => setConfirmDelete(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={() => void remove(note)} disabled={busy}>Delete note</Button>
          </div> : <div className="mt-3 flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => {
              setEditing(note); setTitle(note.title); setBody(note.body); setError(""); setMessage("");
              document.getElementById("note-title")?.focus();
            }}>Edit</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(note.id)}>Delete</Button>
          </div>}
        </li>)}</ul> : <EmptyState icon={<FileText size={22} />} title="No notes yet" description="Keep project decisions and findings alongside the repository." />}
      <MoreRows {...state} label="Load more notes" />
    </Panel>
  </div>;
}

function Mapping({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const options = useResource(loadVercelProjects, "Couldn’t load imported Vercel projects.");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.mapVercelProject(id, selected);
      setNotice("Vercel project linked.");
      await Promise.all([refresh(), options.refresh()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t link the Vercel project.");
    } finally {
      setBusy(false);
    }
  }

  return <Panel className="max-w-3xl"><PanelHeading title="Vercel connection" detail="Link deployments to this GitHub repository." />
    {options.error ? <div className="p-4"><ErrorState message={options.error} retry={options.refresh} /></div> :
      options.loading ? <LoadingState label="Loading Vercel projects" /> :
      options.data?.length ? <form className="grid max-w-xl gap-3 p-4 sm:p-5" onSubmit={save}>
        <label className="grid gap-1.5 text-sm font-medium">Vercel project<select aria-label="Vercel project" className="field" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Choose an imported project</option>{options.data.map(item => <option key={item.provider_project_id} value={item.provider_project_id}>{item.name}{item.project_id === id ? " (linked here)" : item.project_id ? " (linked elsewhere)" : ""}</option>)}
        </select></label>
        {notice && <p role="status" className="text-sm text-indigo-900">{notice}</p>}
        {error && <ErrorState message={error} />}
        <Button type="submit" variant="primary" className="justify-self-start" disabled={busy || !selected}>{busy ? "Linking…" : "Link project"}</Button>
      </form> : <EmptyState icon={<Rocket size={23} />} title="No Vercel projects imported" description="Connect Vercel and sync your deployments from Settings." action={<LinkButton href="/settings#vercel" size="sm">Open Vercel settings</LinkButton>} />}
  </Panel>;
}
