"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { Activity, Boxes, Code2, FileText, Search } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type { SearchResult } from "@/lib/api/types";

export function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState(""); const [results, setResults] = useState<SearchResult[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(false); const [active, setActive] = useState(0); const input = useRef<HTMLInputElement>(null); const router = useRouter();
  useEffect(() => {
    let obsolete = false;
    const term = query.trim();
    const timer = setTimeout(async () => {
      if (!open || term.length < 2) {
        setResults([]);
        setError("");
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const matches = await api.search(term);
        if (!obsolete) {
          setResults(matches);
          setError("");
        }
      } catch (error) {
        if (!obsolete) setError(error instanceof ApiClientError ? error.message : "Search is unavailable.");
      } finally {
        if (!obsolete) setLoading(false);
      }
    }, open && term.length >= 2 ? 180 : 0);
    return () => { obsolete = true; clearTimeout(timer); };
  }, [open, query]);
  const changeOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
      setResults([]);
      setActive(0);
    }
    onOpenChange(next);
  };
  const go = (item: SearchResult) => { changeOpen(false); router.push(item.type === "project" ? `/projects/${encodeURIComponent(item.id)}` : item.type === "snippet" ? `/snippets?open=${encodeURIComponent(item.id)}` : `/projects/${encodeURIComponent(item.project_id ?? "")}?tab=notes#note-${encodeURIComponent(item.id)}`); };
  const icon = (type: SearchResult["type"]) => type === "project" ? <Boxes size={15}/> : type === "snippet" ? <Code2 size={15}/> : <FileText size={15}/>;
  return <Dialog.Root open={open} onOpenChange={changeOpen}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60"/>
    <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[12vh] z-[71] w-[calc(100%-1.5rem)] max-w-[590px] -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-[#15191f] shadow-2xl"
      onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}>
      <Dialog.Title className="sr-only">Search DevHub</Dialog.Title><div className="flex items-center gap-3 border-b border-border px-4"><Search className="text-muted" size={17}/><input ref={input} value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); setActive(n => Math.min(n + 1, Math.max(0, results.length - 1))); } if (e.key === "ArrowUp") { e.preventDefault(); setActive(n => Math.max(n - 1, 0)); } if (e.key === "Enter" && results[active]) go(results[active]); }} placeholder="Search projects, snippets, notes..." className="h-13 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" aria-label="Search query"/><kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] text-faint">ESC</kbd></div><div className="max-h-[55vh] overflow-y-auto p-2">{query.trim().length < 2 ? <div className="px-3 py-8 text-center text-xs text-muted"><Activity className="mx-auto mb-2 text-faint" size={18}/>Type at least 2 characters to search</div> : loading ? <p className="px-3 py-8 text-center text-xs text-muted">Searching…</p> : error ? <p role="alert" className="px-3 py-8 text-center text-xs text-red-300">{error}</p> : results.length ? results.map((item, i) => <button key={`${item.type}:${item.id}`} onMouseEnter={() => setActive(i)} onClick={() => go(item)} className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left ${i === active ? "bg-elevated" : "hover:bg-elevated/60"}`}><span className="text-muted">{icon(item.type)}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm">{item.title}</span>{item.subtitle && <span className="mt-0.5 block truncate text-[11px] text-faint">{item.subtitle}</span>}</span><span className="text-[10px] uppercase tracking-wider text-faint">{item.type}</span></button>) : <p className="px-3 py-8 text-center text-xs text-muted">No matching projects, snippets, or notes.</p>}</div><div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[10px] text-faint"><span>Search across your workspace</span><span>↑↓ navigate · ↵ open</span></div></Dialog.Content></Dialog.Portal></Dialog.Root>;
}
