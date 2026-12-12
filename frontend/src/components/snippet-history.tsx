"use client";

import { useCallback, useState } from "react";
import { History } from "lucide-react";
import { api } from "@/lib/api/client";
import type { SnippetVersion } from "@/lib/api/types";
import { Button, ErrorState, LoadingState, MoreRows } from "@/components/ui";
import { CodeBlock } from "@/components/code-block";
import { shortDate } from "@/lib/utils";
import { usePagedResource } from "@/lib/use-paged-resource";

export function SnippetHistory({ snippetId, language }: { snippetId: string; language: string }) {
  const [open, setOpen] = useState(false);
  return <div className="border-t border-border">
    <div className="px-4 py-2"><Button size="sm" variant="ghost" onClick={() => setOpen(value => !value)} aria-expanded={open}><History size={13}/>{open ? "Hide version history" : "Version history"}</Button></div>
    {open && <VersionList snippetId={snippetId} language={language} />}
  </div>;
}

function VersionList({ snippetId, language }: { snippetId: string; language: string }) {
  const load = useCallback((offset?: string) => api.snippetVersions(snippetId, { limit: 20, offset }), [snippetId]);
  const versions = usePagedResource(load, "Couldn’t load snippet history.");
  const [selected, setSelected] = useState<SnippetVersion | null>(null);
  return <div className="border-t border-border">
    {versions.error ? <div className="p-3"><ErrorState message={versions.error} retry={versions.refresh}/></div> :
      versions.loading ? <LoadingState label="Loading version history" /> :
      versions.items.length ? <>
        <div className="divide-y divide-border">{versions.items.map(version => <button key={version.id} onClick={() => setSelected(version)} aria-pressed={selected?.id === version.id} className={`flex min-h-11 w-full items-center justify-between px-4 py-2 text-left text-sm ${selected?.id === version.id ? "bg-[#eeebff] text-accent" : "hover:bg-elevated"}`}><span>Version {version.version}</span><time className="text-xs text-muted">{shortDate(version.created_at)}</time></button>)}</div>
        <MoreRows {...versions} label="Load older versions" />
        {selected && <div className="code-surface"><p className="border-b border-white/10 px-4 py-2.5 text-xs text-[#d4cfea]">Version {selected.version}</p><CodeBlock code={selected.code} language={language}/></div>}
      </> : <p className="px-4 py-3 text-xs text-muted">No earlier versions are available.</p>}
  </div>;
}
