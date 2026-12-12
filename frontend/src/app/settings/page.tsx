"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiClientError } from "@/lib/api/client";
import type { IntegrationStatus, User } from "@/lib/api/types";
import { shortDate } from "@/lib/utils";
import { Button, ErrorState, Panel, PanelHeading, Skeleton } from "@/components/ui";
import { PageHeading } from "@/components/page-heading";

export default function SettingsPage() {
  const [integrations, setIntegrations] = useState<IntegrationStatus[]>([]);
  const [user, setUser] = useState<User>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");
  const [teamId, setTeamId] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, account] = await Promise.all([api.integrations(), api.me()]);
      setIntegrations(list);
      setUser(account);
    } catch (error) {
      setError(message(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function perform(operation: () => Promise<unknown>, success?: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await operation();
      setNotice(success ?? (typeof result === "string" ? result : ""));
    } catch (error) {
      setError(message(error));
    } finally {
      await load();
      setBusy(false);
    }
  }

  return <>
    <PageHeading eyebrow="Workspace" title="Settings" description="Manage your account and provider connections." />
    <div className="grid max-w-4xl gap-4">
      {error && <ErrorState message={error} retry={() => { setError(""); void load(); }} />}
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      <Panel>
        <PanelHeading title="Account" />
        {loading ? <Skeleton className="m-4 h-8 w-48" /> : user &&
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div><p className="font-medium">{user.name || "GitHub account"}</p>{user.email && <p className="text-xs text-muted">{user.email}</p>}</div>
            <Button disabled={busy} onClick={() => void perform(async () => {
              await api.logout();
              window.location.replace("/sign-in");
            }, "Signed out.")}>Sign out</Button>
          </div>}
      </Panel>
      <Panel>
        <PanelHeading title="Integrations" />
        {loading ? <Skeleton className="m-4 h-20" /> : integrations.map(item =>
          <section key={item.provider} className="space-y-3 border-b border-border p-4 last:border-b-0">
            <h2 className="font-medium">{item.provider === "github" ? "GitHub" : "Vercel"}</h2>
            <p className="text-sm text-muted">{item.connected ? "Connected" : "Disconnected"}
              {item.last_synced_at && ` · Last synced ${shortDate(item.last_synced_at)}`}
            </p>
            {item.sync_error && <p className="text-sm text-red-300">{item.sync_error} Cached data may be out of date.</p>}
            {item.connected ? <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy || item.sync_state === "syncing"}
                onClick={() => void perform(async () => {
                  const { sync } = await api.sync(item.provider);
                  return sync.has_more ? "Batch synchronized. Run sync again to continue, or let the scheduled sync pick it up." : "Synchronization finished.";
                })}>
                {item.sync_state === "syncing" ? "Syncing…" : item.provider === "github" ? "Import and sync repositories" : "Sync deployments"}
              </Button>
              <Button disabled={busy} onClick={() => void perform(() => api.disconnect(item.provider), "Provider disconnected.")}>Disconnect</Button>
              <Button disabled={busy} onClick={() => void load()}>Refresh status</Button>
            </div> : item.provider === "github" ?
              <a className="inline-flex text-sm text-blue-300 hover:underline" href={api.signInUrl()}>Connect GitHub</a> :
              <form className="grid max-w-lg gap-3" onSubmit={event => {
                event.preventDefault();
                const credential = token.trim();
                setToken("");
                void perform(() => api.saveVercel(credential, teamId.trim() || undefined), "Vercel connected. Sync to import projects.");
              }}>
                <label className="grid gap-1 text-sm">Vercel access token
                  <input required minLength={10} maxLength={500} type="password" value={token} autoComplete="off"
                    onChange={event => setToken(event.target.value)} className="rounded border border-border bg-canvas p-2" />
                </label>
                <label className="grid gap-1 text-sm">Team ID (optional)
                  <input maxLength={100} value={teamId} onChange={event => setTeamId(event.target.value)}
                    className="rounded border border-border bg-canvas p-2" />
                </label>
                <Button type="submit" disabled={busy}>Connect Vercel</Button>
              </form>}
          </section>)}
      </Panel>
    </div>
  </>;
}

function message(error: unknown) {
  return error instanceof ApiClientError ? error.message : "Unable to complete the request.";
}
