"use client";

import { Check, Github, LogOut, RefreshCw, Triangle, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PageHeading } from "@/components/page-heading";
import { Button, buttonStyles, ErrorState, LoadingState, Panel, PanelHeading } from "@/components/ui";
import { api } from "@/lib/api/client";
import type { IntegrationStatus } from "@/lib/api/types";
import { useResource } from "@/lib/use-resource";
import { cn, shortDate } from "@/lib/utils";

const loadSettings = async () => {
  const [account, integrations] = await Promise.all([api.me(), api.integrations()]);
  return { account, integrations };
};

export default function SettingsPage() {
  const settings = useResource(loadSettings, "Couldn’t load settings.");
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const account = settings.data?.account;

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await api.logout();
      window.location.replace("/sign-in");
    } catch (cause) {
      setSignOutError(formatError(cause));
      setSigningOut(false);
    }
  }

  return <>
    <PageHeading title="Settings" description="Manage your account, repositories, and deployment connections." />
    <div className="grid max-w-5xl gap-4">
      {settings.error && <ErrorState message={settings.error} retry={settings.refresh} />}
      {signOutError && <ErrorState message={signOutError} />}
      {settings.loading && !settings.data ? <LoadingState label="Loading settings" /> :
        <>
          {account && <Panel>
            <PanelHeading title="Account" />
            <div className="flex flex-wrap items-center gap-3 p-4 sm:p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#eeebff] text-accent"><UserRound size={21} aria-hidden="true" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{account.name || "GitHub account"}</p>
                {account.email && <p className="truncate text-sm text-muted">{account.email}</p>}
              </div>
              <Button size="sm" disabled={signingOut} onClick={() => void signOut()}><LogOut size={15} aria-hidden="true" /> {signingOut ? "Signing out…" : "Sign out"}</Button>
            </div>
          </Panel>}
          {settings.data?.integrations.map(item => <Integration key={item.provider} item={item} refresh={settings.refresh} />)}
        </>}
    </div>
  </>;
}

function Integration({ item, refresh }: { item: IntegrationStatus; refresh: () => Promise<void> }) {
  const [pending, setPending] = useState<"sync" | "disconnect" | "connect" | "refresh" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const stopSync = useRef({ requested: false });
  const github = item.provider === "github";
  const name = github ? "GitHub" : "Vercel";
  const Icon = github ? Github : Triangle;

  useEffect(() => {
    const stop = stopSync.current;
    return () => { stop.requested = true; };
  }, []);

  async function perform(task: NonNullable<typeof pending>, operation: () => Promise<string | void>) {
    setPending(task);
    setError("");
    setNotice("");
    try {
      const result = await operation();
      if (result) setNotice(result);
      if (task !== "refresh") await refresh();
    } catch (cause) {
      setNotice("");
      setError(formatError(cause));
    } finally {
      setPending(null);
    }
  }

  return <Panel id={item.provider} className="scroll-mt-20 p-4 sm:p-5">
    <div className="flex flex-wrap items-start gap-3">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", github ? "bg-[#eeebff] text-accent" : "bg-elevated text-foreground")}><Icon size={21} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold tracking-tight">{name}</h2>
        <p className="mt-1 text-sm text-muted">{github ? "Import repositories and sync activity." : "Track deployment history and production status."}</p>
      </div>
      <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", item.connected ? "bg-emerald-50 text-emerald-800" : "bg-elevated text-muted")}>
        {item.connected && <Check size={13} aria-hidden="true" />}{item.connected ? "Connected" : "Disconnected"}
      </span>
    </div>
    <div className="mt-4 border-t border-border pt-4">
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      {notice && <p role="status" className="mb-3 rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900">{notice}</p>}
      {item.sync_error && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{item.sync_error} The last successful import is still available.</p>}
      {item.connected ? <>
        {item.last_synced_at && <p className="mb-3 text-sm text-muted">Last synced {shortDate(item.last_synced_at)}</p>}
        {confirmDisconnect ? <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3">
          <p className="mr-auto text-sm text-rose-900">Disconnect {name} and stop future syncs?</p>
          <Button size="sm" onClick={() => setConfirmDisconnect(false)}>Cancel</Button>
          <Button size="sm" variant="danger" disabled={Boolean(pending)} onClick={() => void perform("disconnect", async () => {
            await api.disconnect(item.provider);
            setConfirmDisconnect(false);
            return `${name} disconnected.`;
          })}>Disconnect</Button>
        </div> : <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={Boolean(pending) || item.sync_state === "syncing"}
            onClick={() => void perform("sync", async () => {
              stopSync.current.requested = false;
              let batch = 0;
              let imported = 0;
              let hasMore: boolean;
              do {
                batch++;
                setNotice(`Syncing batch ${batch}. Keep this page open.`);
                const { sync } = await api.sync(item.provider);
                imported += sync.imported;
                hasMore = sync.has_more;
              } while (hasMore && !stopSync.current.requested);
              const added = imported ? ` ${imported} new ${github ? "repositories" : "projects"} added.` : "";
              return hasMore ? `Sync paused. Run it again to continue.${added}` : `Synchronization finished.${added}`;
            })}>
            <RefreshCw size={16} className={pending === "sync" ? "animate-spin" : undefined} aria-hidden="true" />
            {pending === "sync" || item.sync_state === "syncing" ? "Syncing…" : github ? "Import and sync repositories" : "Sync deployments"}
          </Button>
          {pending === "sync" && <Button onClick={() => { stopSync.current.requested = true; setNotice("Will pause after the current batch."); }}>Pause after this batch</Button>}
          <Button disabled={Boolean(pending)} onClick={() => void perform("refresh", refresh)}>Refresh status</Button>
          <Button variant="ghost" disabled={Boolean(pending)} onClick={() => setConfirmDisconnect(true)}>Disconnect</Button>
        </div>}
      </> : github ? <a className={buttonStyles("primary")} href={api.signInUrl()}><Github size={17} aria-hidden="true" /> Connect GitHub</a> :
        <form className="grid max-w-xl gap-3 sm:grid-cols-2" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const token = String(data.get("token") ?? "").trim();
          const team = String(data.get("team") ?? "").trim();
          void perform("connect", async () => {
            await api.saveVercel(token, team || undefined);
            form.reset();
            return "Vercel connected. Sync deployments to import your projects.";
          });
        }}>
          <label className="grid gap-1.5 text-sm font-medium">Vercel access token<input name="token" required minLength={10} maxLength={500} type="password" autoComplete="off" className="field" /></label>
          <label className="grid gap-1.5 text-sm font-medium">Team ID (optional)<input name="team" maxLength={100} className="field" /></label>
          <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={Boolean(pending)}>{pending === "connect" ? "Connecting…" : "Connect Vercel"}</Button></div>
        </form>}
    </div>
  </Panel>;
}

function formatError(cause: unknown) {
  return cause instanceof Error ? cause.message : "Couldn’t complete the request.";
}
