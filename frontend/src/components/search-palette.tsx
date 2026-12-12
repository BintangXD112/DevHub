"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, CodeXml, FileText, FolderGit2, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { SearchResult } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui";

const kinds = { project: FolderGit2, snippet: CodeXml, note: FileText };

export function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const router = useRouter();
  const term = query.trim();

  useEffect(() => {
    if (!open || term.length < 2) return;
    let obsolete = false;
    const timer = window.setTimeout(async () => {
      try {
        const matches = await api.search(term);
        if (!obsolete) setResults(matches);
      } catch (cause) {
        if (!obsolete) setError(cause instanceof Error ? cause.message : "Search is unavailable.");
      } finally {
        if (!obsolete) setLoading(false);
      }
    }, 180);
    return () => { obsolete = true; window.clearTimeout(timer); };
  }, [open, term]);

  function reset() {
    setQuery("");
    setResults([]);
    setActive(0);
    setError("");
    setLoading(false);
  }

  function changeOpen(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  function go(item: SearchResult) {
    changeOpen(false);
    const id = encodeURIComponent(item.id);
    if (item.type === "project") router.push(`/projects/${id}`);
    else if (item.type === "snippet") router.push(`/snippets?open=${id}`);
    else if (item.project_id) router.push(`/projects/${encodeURIComponent(item.project_id)}?tab=notes&note=${id}#note-${id}`);
  }

  return <Dialog.Root open={open} onOpenChange={changeOpen}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[70] bg-[#17162b]/50 backdrop-blur-[2px]" />
    <Dialog.Content aria-describedby={undefined} className="fixed top-[max(3vh,1rem)] left-1/2 z-[71] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-[20px] border border-border bg-white shadow-[0_22px_85px_#17152a4a] sm:top-[13vh]"
      onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}>
      <Dialog.Title className="sr-only">Search DevHub</Dialog.Title>
      <div className="flex items-center gap-3 border-b border-border px-4 sm:px-5">
        <Search size={20} className="shrink-0 text-accent" aria-hidden="true" />
        <input ref={input} value={query} onChange={event => {
          const value = event.target.value;
          if (value.trim() !== term) {
            setResults([]);
            setError("");
            setActive(0);
            setLoading(value.trim().length >= 2);
          }
          setQuery(value);
        }} onKeyDown={event => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = Math.max(0, Math.min(results.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
            setActive(next);
            buttons.current[next]?.scrollIntoView({ block: "nearest" });
          } else if (event.key === "Enter" && results[active]) {
            event.preventDefault();
            go(results[active]);
          }
        }} placeholder="Search projects, snippets, notes" className="h-14 min-w-0 flex-1 bg-transparent text-sm outline-none sm:text-base" aria-label="Search query" />
        <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label="Close search"><X size={19} aria-hidden="true" /></Button></Dialog.Close>
      </div>
      <div className="max-h-[60dvh] overflow-auto p-2.5 sm:p-3" aria-live="polite">
        {term.length < 2 ? <p className="p-5 text-center text-sm text-muted">Enter at least two characters.</p> :
          loading ? <p className="p-5 text-center text-sm text-muted">Searching…</p> :
          error ? <p role="alert" className="m-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{error}</p> :
          results.length ? <ul className="grid gap-1">{results.map((item, index) => {
            const Icon = kinds[item.type];
            return <li key={`${item.type}:${item.id}`}><button type="button" ref={element => { buttons.current[index] = element; }}
              onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onClick={() => go(item)}
              className={cn("flex min-h-[54px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left", index === active ? "bg-[#eeebff]" : "hover:bg-elevated")}>
              <Icon className="shrink-0 text-accent" size={19} aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span>
                {item.subtitle && <span className="block truncate text-xs text-muted">{item.subtitle}</span>}</span>
              <span className="text-xs text-muted capitalize">{item.type}</span>
              <ArrowUpRight size={15} className="shrink-0 text-accent" aria-hidden="true" />
            </button></li>;
          })}</ul> : <p className="p-5 text-center text-sm text-muted">No matching projects, snippets, or notes.</p>}
      </div>
      <div className="hidden gap-4 border-t border-border px-5 py-3 text-xs text-muted sm:flex">
        <span>↑ ↓ Move</span><span>↵ Open</span><span className="ml-auto">Esc Close</span>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
