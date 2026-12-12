"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type { SnippetVersion } from "@/lib/api/types";
import { Button, ErrorState, Skeleton } from "@/components/ui";
import { CodeBlock } from "@/components/code-block";
import { shortDate } from "@/lib/utils";

export function SnippetHistory({ snippetId, language }: { snippetId: string; language: string }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<SnippetVersion[]>([]);
  const [selected, setSelected] = useState<SnippetVersion | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    if (versions.length) return;
    setLoading(true);
    try { setVersions((await api.snippetVersions(snippetId)).items); }
    catch (cause) { setError(cause instanceof ApiClientError ? cause.message : "Could not load snippet history."); }
    finally { setLoading(false); }
  };
  const toggle = () => {
    if (open) { setOpen(false); setSelected(null); return; }
    setOpen(true);
    void load();
  };

  return <div className="border-t border-border">
    <div className="px-4 py-2"><Button size="sm" variant="ghost" onClick={() => void toggle()} aria-expanded={open}><History size={13}/>{open ? "Hide version history" : "Version history"}</Button></div>
    {open && <div className="border-t border-border">
      {error ? <div className="p-3"><ErrorState message={error} retry={() => { setError(""); setVersions([]); void load(); }}/></div> : loading ? <div className="space-y-2 p-3"><Skeleton className="h-7"/><Skeleton className="h-7"/></div> : versions.length ? <>
        <div className="divide-y divide-border">{versions.map(version => <button key={version.id} onClick={() => setSelected(version)} className={`flex w-full items-center justify-between px-4 py-2 text-left text-xs ${selected?.id === version.id ? "bg-blue-500/[.08]" : "hover:bg-elevated/50"}`}><span>Version {version.version}</span><time className="text-[10px] text-faint">{shortDate(version.created_at)}</time></button>)}</div>
        {selected && <div className="border-t border-border"><p className="px-4 py-2 text-[10px] text-muted">Read-only snapshot · Version {selected.version}</p><CodeBlock code={selected.code} language={language}/></div>}
      </> : <p className="px-4 py-3 text-xs text-muted">No earlier versions are available.</p>}
    </div>}
  </div>;
}
