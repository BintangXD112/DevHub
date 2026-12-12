"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, CodeXml, Copy, Heart, Pin, Plus, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { CodeBlock } from "@/components/code-block";
import { PageHeading } from "@/components/page-heading";
import { SnippetHistory } from "@/components/snippet-history";
import { Button, EmptyState, ErrorState, LoadingState, MoreRows, Panel } from "@/components/ui";
import { api } from "@/lib/api/client";
import type { Project, Snippet } from "@/lib/api/types";
import { collectPages } from "@/lib/pagination";
import { usePagedResource } from "@/lib/use-paged-resource";
import { useResource } from "@/lib/use-resource";
import { cn, shortDate } from "@/lib/utils";

const languages = ["typescript", "javascript", "go", "rust", "php", "python", "sql", "bash", "powershell", "dockerfile", "yaml", "json", "luau", "html", "css", "text"];
const loadProjects = () => collectPages(offset => api.projects({ limit: 100, offset }));
const filters = [
  { value: "all", label: "All snippets" }, { value: "favorites", label: "Favorites" }, { value: "pinned", label: "Pinned" },
] as const;

type Filter = typeof filters[number]["value"];
type Form = { title: string; description: string; language: string; code: string; tags: string; project_id: string };

export default function SnippetsPage() {
  return <Suspense fallback={<LoadingState label="Loading snippets" />}><SnippetsContent /></Suspense>;
}

function SnippetsContent() {
  const params = useSearchParams();
  const router = useRouter();
  const projectId = params.get("project") ?? "";
  const selectedId = params.get("open");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [language, setLanguage] = useState("");
  const [editor, setEditor] = useState<Snippet | "new" | null>(params.has("new") ? "new" : null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback((offset?: string) => api.snippets({
    limit: 24, offset, q: query || undefined, language: language || undefined, project_id: projectId || undefined,
    favorite: filter === "favorites" ? "true" : undefined, pinned: filter === "pinned" ? "true" : undefined,
  }), [query, language, projectId, filter]);
  const snippets = usePagedResource(load, "Couldn’t load snippets.");
  const loadSelected = useCallback(() => selectedId ? api.snippet(selectedId) : Promise.resolve(null), [selectedId]);
  const selection = useResource(loadSelected, "Couldn’t load the selected snippet.");
  const items = snippets.items;
  const selected = selection.data?.id === selectedId ? selection.data : items.find(item => item.id === selectedId);

  function select(id?: string) {
    setNotice("");
    setError("");
    const next = new URLSearchParams();
    if (projectId) next.set("project", projectId);
    if (id) next.set("open", id);
    router.replace(next.size ? `/snippets?${next}` : "/snippets", { scroll: false });
  }

  async function toggle(key: "favorite" | "pinned", item: Snippet) {
    setBusy(true);
    setError("");
    try {
      await api.updateSnippetFlags(item.id, { [key]: !item[key] });
      await Promise.all([snippets.refresh(), selection.refresh()]);
    } catch (cause) {
      setError(message(cause, "Couldn’t update the snippet."));
    } finally {
      setBusy(false);
    }
  }

  async function copy(item: Snippet) {
    try {
      await navigator.clipboard.writeText(item.code);
      setNotice("Copied to clipboard.");
      void api.copySnippet(item.id).catch(() => {});
    } catch {
      setNotice("Copy is unavailable. You can select the code and copy it manually.");
    }
  }

  async function remove(item: Snippet) {
    setBusy(true);
    setError("");
    try {
      await api.deleteSnippet(item.id);
      setConfirmDelete(false);
      select();
      setNotice("Snippet deleted.");
      await snippets.refresh();
    } catch (cause) {
      setConfirmDelete(false);
      setError(message(cause, "Couldn’t delete the snippet."));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageHeading title="Snippets" description="Save and find the code you reach for often."
      action={<Button variant="primary" onClick={() => setEditor("new")}><Plus size={17} aria-hidden="true" /> New snippet</Button>} />
    {projectId && <p className="mb-3 text-sm text-muted">Showing snippets for one project. <Link href="/snippets" className="font-semibold text-accent hover:underline">Show all snippets</Link></p>}
    {notice && <p role="status" className="mb-3 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-2.5 text-sm text-indigo-900">{notice}</p>}
    {error && <div className="mb-3"><ErrorState message={error} /></div>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(260px,330px)_minmax(0,1fr)]">
      <Panel className={cn("overflow-hidden", selectedId && "hidden xl:block")}>
        <div className="grid gap-2 border-b border-border p-3.5">
          <label className="relative block">
            <Search size={16} className="absolute top-3 left-3 text-faint" aria-hidden="true" />
            <input className="field pl-9" type="search" aria-label="Search snippets" placeholder="Search snippets" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-elevated p-1" aria-label="Filter snippets">
            {filters.map(item => <button key={item.value} type="button" aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
              className={cn("min-h-9 rounded-lg px-1 text-xs font-semibold", filter === item.value ? "bg-white text-accent shadow-sm" : "text-muted hover:text-foreground")}>
              {item.label}
            </button>)}
          </div>
          <select aria-label="Filter snippet language" value={language} onChange={event => setLanguage(event.target.value)} className="field">
            <option value="">All languages</option>{languages.map(item => <option key={item}>{item}</option>)}
          </select>
        </div>
        {snippets.error ? <div className="p-3"><ErrorState message={snippets.error} retry={snippets.refresh} /></div> :
          snippets.loading ? <LoadingState label="Loading snippets" /> :
          !items.length ? <EmptyState icon={<CodeXml size={21} />} title="No snippets found" description={query || filter !== "all" || language ? "Try a different search or filter." : "Add your first reusable code snippet."}
            action={!query && filter === "all" && !language && <Button size="sm" onClick={() => setEditor("new")}>Create a snippet</Button>} /> :
          <ul className="max-h-[64dvh] divide-y divide-border overflow-auto">
            {items.map(item => <li key={item.id}><button type="button" aria-current={selectedId === item.id ? "true" : undefined} onClick={() => select(item.id)}
              className={cn("flex min-h-[64px] w-full items-start gap-3 px-4 py-3 text-left", selectedId === item.id ? "bg-[#f0edff]" : "hover:bg-canvas")}>
              <CodeXml size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span>
                <span className="mt-1 block truncate text-xs text-muted">{[item.language, item.project?.name].filter(Boolean).join(" · ")}</span></span>
              {item.pinned && <Pin size={14} aria-label="Pinned" role="img" className="shrink-0 text-accent" />}
            </button></li>)}
          </ul>}
        <MoreRows {...snippets} label="Load more snippets" />
      </Panel>
      <Panel className={cn("overflow-hidden", !selectedId && "hidden xl:block")}>
        <div className="border-b border-border p-2 xl:hidden"><Button variant="ghost" size="sm" onClick={() => select()}><ArrowLeft size={17} aria-hidden="true" /> Back to snippets</Button></div>
        {selection.error ? <div className="p-4"><ErrorState message={selection.error} retry={selection.refresh} /></div> :
          selected ? <>
            <div className="p-4 sm:p-5">
              <h2 className="text-[1.5rem] font-bold tracking-tight [overflow-wrap:anywhere]">{selected.title}</h2>
              {selected.description && <p className="mt-2 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{selected.description}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {selected.project && <Link href={`/projects/${encodeURIComponent(selected.project.id)}`} className="rounded-md bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-800 hover:underline">{selected.project.name}</Link>}
                {selected.tags.map(tag => <span key={tag.id} className="rounded-md bg-elevated px-2 py-1 text-xs text-muted">{tag.name}</span>)}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => void copy(selected)}><Copy size={15} aria-hidden="true" /> Copy code</Button>
                <Button size="sm" aria-label="Toggle favorite" aria-pressed={selected.favorite} disabled={busy} onClick={() => void toggle("favorite", selected)}><Heart size={16} fill={selected.favorite ? "currentColor" : "none"} aria-hidden="true" /></Button>
                <Button size="sm" aria-label="Toggle pin" aria-pressed={selected.pinned} disabled={busy} onClick={() => void toggle("pinned", selected)}><Pin size={16} fill={selected.pinned ? "currentColor" : "none"} aria-hidden="true" /></Button>
                <Button size="sm" onClick={() => setEditor(selected)}>Edit</Button>
                <Button variant="danger" size="sm" aria-label="Delete snippet" onClick={() => setConfirmDelete(true)}><Trash2 size={15} aria-hidden="true" /></Button>
              </div>
            </div>
            <div className="code-surface">
              <div className="flex flex-wrap justify-between gap-2 border-b border-white/10 px-4 py-2.5 text-xs text-[#d4cfea] sm:px-5">
                <span className="font-mono">{selected.language}</span><span>Updated {shortDate(selected.updated_at)}</span>
              </div>
              <CodeBlock code={selected.code} language={selected.language} />
            </div>
            <SnippetHistory key={`${selected.id}-${selected.updated_at}`} snippetId={selected.id} language={selected.language} />
          </> : selectedId && selection.loading ? <LoadingState label="Opening snippet" /> :
          <EmptyState icon={<CodeXml size={24} />} title="Select a snippet" description="Choose a snippet to view its code, tags, and version history." />}
      </Panel>
    </div>
    {editor && <SnippetEditor initial={editor === "new" ? undefined : editor} projectId={projectId} onClose={() => {
      setEditor(null);
      if (params.has("new")) select(selectedId ?? undefined);
    }} onSaved={async item => {
      setEditor(null);
      select(item.id);
      setNotice("Snippet saved.");
      await Promise.all([snippets.refresh(), item.id === selectedId ? selection.refresh() : Promise.resolve()]);
    }} />}
    {confirmDelete && selected && <Dialog.Root open onOpenChange={setConfirmDelete}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[65] bg-[#17162b]/45" />
      <Dialog.Content className="fixed top-1/2 left-1/2 z-[66] w-[calc(100%-2rem)] max-w-md -translate-1/2 rounded-2xl bg-white p-5 shadow-2xl">
        <Dialog.Title className="text-lg font-bold">Delete snippet?</Dialog.Title>
        <Dialog.Description className="mt-2 text-sm text-muted">This also removes its version history.</Dialog.Description>
        <div className="mt-5 flex justify-end gap-2"><Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
          <Button variant="danger" disabled={busy} onClick={() => void remove(selected)}>Delete snippet</Button></div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>}
  </>;
}

function SnippetEditor({ initial, projectId, onClose, onSaved }: {
  initial?: Snippet; projectId: string; onClose: () => void; onSaved: (item: Snippet) => Promise<void>;
}) {
  const [form, setForm] = useState<Form>({
    title: initial?.title ?? "", description: initial?.description ?? "", code: initial?.code ?? "",
    language: initial?.language ?? "typescript", tags: initial?.tags.map(tag => tag.name).join(", ") ?? "",
    project_id: initial?.project_id ?? projectId,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const projects = useResource(loadProjects, "Couldn’t load projects.");
  const available = projects.data ?? [];
  const missingProject = form.project_id && !available.some(project => project.id === form.project_id);
  const availableLanguages = languages.includes(form.language) ? languages : [...languages, form.language];

  function change(key: keyof Form, value: string) {
    setForm(previous => ({ ...previous, [key]: value }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !form.title.trim() || !form.code.trim()) return;
    setPending(true);
    setError("");
    try {
      const value = { ...form, title: form.title.trim(), project_id: form.project_id || null,
        tags: form.tags.split(",").map(tag => tag.trim()).filter(Boolean).map(name => ({ id: name, name })) };
      const saved = initial ? await api.updateSnippet(initial.id, value) : await api.createSnippet(value);
      await onSaved(saved);
    } catch (cause) {
      setError(message(cause, "Couldn’t save the snippet."));
      setPending(false);
    }
  }

  return <Dialog.Root open onOpenChange={open => { if (!open && !pending) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[65] bg-[#17162b]/50" />
    <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-[66] max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-2xl -translate-1/2 overflow-y-auto rounded-2xl bg-white shadow-2xl">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-white px-4 py-3 sm:px-6">
        <Dialog.Title className="text-lg font-bold tracking-tight">{initial ? "Edit snippet" : "New snippet"}</Dialog.Title>
        <Dialog.Close asChild><Button size="icon" variant="ghost" disabled={pending} aria-label="Close editor"><X size={19} aria-hidden="true" /></Button></Dialog.Close>
      </div>
      <form className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-6" onSubmit={save}>
        <label className="grid gap-1.5 text-sm font-medium">Title<input required maxLength={200} className="field" value={form.title} onChange={event => change("title", event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Language<select aria-label="Language" className="field" value={form.language} onChange={event => change("language", event.target.value)}>{availableLanguages.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Description<input maxLength={2000} className="field" value={form.description} onChange={event => change("description", event.target.value)} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Project association<select aria-label="Project association" className="field" value={form.project_id} onChange={event => change("project_id", event.target.value)}>
          <option value="">No project</option>{missingProject && <option value={form.project_id}>{initial?.project?.name ?? "Linked project"}</option>}
          {available.map((project: Project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select></label>
        <label className="grid gap-1.5 text-sm font-medium">Tags<input className="field" placeholder="Separate tags with commas" value={form.tags} onChange={event => change("tags", event.target.value)} /></label>
        {projects.error && <p role="status" className="text-sm text-muted sm:col-span-2">{projects.error}</p>}
        <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Code
          <textarea required aria-label="Code" spellCheck={false} className="field code-surface min-h-44 resize-y font-mono text-xs leading-6" value={form.code} onChange={event => change("code", event.target.value)} />
        </label>
        {error && <div className="sm:col-span-2"><ErrorState message={error} /></div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><Dialog.Close asChild><Button disabled={pending}>Cancel</Button></Dialog.Close>
          <Button type="submit" variant="primary" disabled={pending || !form.title.trim() || !form.code.trim()}>{pending ? "Saving…" : "Save snippet"}</Button></div>
      </form>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}

function message(cause: unknown, fallback: string) { return cause instanceof Error ? cause.message : fallback; }
