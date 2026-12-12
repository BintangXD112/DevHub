import { z } from "zod";
import type { Activity, DashboardSummary, Deployment, IntegrationStatus, Paginated, Project, ProjectDetail, ProjectNote, SearchResult, Snippet, SnippetVersion, Tag, User } from "./types";

const apiErrorSchema = z.object({ error: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(), code: z.string().optional(), message: z.string().optional() }).passthrough();
const apiBase = process.env.NEXT_PUBLIC_DEVHUB_API_URL?.replace(/\/$/, "");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown, fallback = "") => typeof value === "string" ? value : fallback;
const num = (value: unknown) => typeof value === "number" ? value : null;
const bool = (value: unknown) => value === true;
const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  const serialized = search.toString(); return serialized ? `?${serialized}` : "";
};

export class ApiClientError extends Error {
  constructor(message: string, public readonly status: number, public readonly code = "request_failed") { super(message); this.name = "ApiClientError"; }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!apiBase) throw new ApiClientError("The API is not configured. Set NEXT_PUBLIC_DEVHUB_API_URL to connect DevHub.", 503, "api_not_configured");
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, { ...init, credentials: "include", headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers }, cache: "no-store" });
  } catch { throw new ApiClientError("Could not reach the DevHub API. Check your connection and try again.", 0, "network_error"); }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => ({}));
    const parsed = apiErrorSchema.safeParse(payload);
    const detail = parsed.success ? parsed.data.error : undefined;
    throw new ApiClientError(detail?.message ?? (parsed.success ? parsed.data.message : undefined) ?? `Request failed (${response.status}).`, response.status, detail?.code ?? (parsed.success ? parsed.data.code : undefined) ?? "request_failed");
  }
  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !("data" in payload)) return payload as T;
  if (Array.isArray(payload.data)) {
    const meta = isRecord(payload.meta) ? payload.meta : {};
    const total = num(meta.total);
    const offset = num(meta.offset) ?? 0;
    const next = total !== null && offset + payload.data.length < total ? String(offset + payload.data.length) : null;
    return { items: payload.data, total: total ?? undefined, next_cursor: next } as T;
  }
  return payload.data as T;
}

function toProject(value: unknown, extras: { github?: unknown; vercel?: unknown; activity?: unknown } = {}): ProjectDetail {
  const row = isRecord(value) ? value : {};
  const github = isRecord(extras.github) ? extras.github : {};
  const vercel = isRecord(extras.vercel) ? extras.vercel : {};
  const activity = isRecord(extras.activity) ? extras.activity : {};
  const id = str(row.id);
  const name = str(row.name, "Untitled project");
  const activityClass = str(activity.classification ?? row.activity_class).toLowerCase();
  const state = str(row.production_state).toLowerCase();
  const base: ProjectDetail = {
    id, name, full_name: str(github.full_name ?? row.full_name, name), description: str(github.description ?? row.description) || null,
    language: str(github.primary_language ?? row.language) || null,
    visibility: ["public", "private"].includes(str(github.visibility ?? row.visibility).toLowerCase()) ? str(github.visibility ?? row.visibility).toLowerCase() as Project["visibility"] : undefined,
    html_url: str(github.html_url ?? row.html_url) || null, default_branch: str(github.default_branch ?? row.default_branch) || null,
    last_activity_at: str(github.pushed_at ?? row.last_activity_at) || null,
    activity_score: num(activity.score ?? row.activity_score),
    activity_class: ["very_active", "active", "idle", "dormant"].includes(activityClass) ? activityClass as Project["activity_class"] : null,
    open_issues_count: num(github.open_issues_count ?? row.open_issues_count),
    open_pull_requests_count: num(row.open_pull_requests_count),
    github_connected: Object.keys(github).length > 0 ? true : typeof row.github_connected === "boolean" ? row.github_connected : undefined,
    vercel_connected: Object.keys(vercel).length > 0 ? true : typeof row.vercel_connected === "boolean" ? row.vercel_connected : undefined,
    production_state: ["ready", "building", "error", "canceled", "queued"].includes(state) ? state as Project["production_state"] : null,
    created_at: str(row.created_at) || null, updated_at: str(row.updated_at) || null,
  };
  return base;
}

function toActivity(value: unknown): Activity {
  const row = isRecord(value) ? value : {};
  const source = str(row.source).toLowerCase();
  const activityType = str(row.activity_type ?? row.kind).toLowerCase();
  const kind = activityType === "created" || activityType === "updated" ? (source === "snippet" ? "snippet" : source === "note" ? "note" : "push") : activityType;
  const allowed = ["commit", "push", "pull_request", "issue", "deployment", "note", "snippet"];
  const projectId = str(row.project_id);
  return {
    id: str(row.id), kind: (allowed.includes(kind) ? kind : "push") as Activity["kind"], title: str(row.title, "Activity update"),
    summary: str(row.summary) || null, occurred_at: str(row.occurred_at), url: str(row.external_url ?? row.url) || null,
    project: projectId ? { id: projectId, name: str(row.project_name, "Project"), full_name: str(row.project_name, "Project") } : null,
  };
}

function toDeployment(value: unknown): Deployment {
  const row = isRecord(value) ? value : {};
  const state = str(row.state, "unknown").toLowerCase();
  const allowed = ["ready", "building", "error", "canceled", "queued", "unknown"];
  const projectId = str(row.project_id);
  return { id: str(row.id), state: (allowed.includes(state) ? state : "unknown") as Deployment["state"], environment: str(row.target) || null,
    branch: str(row.source) || null, commit_sha: str(row.commit_sha) || null, url: str(row.url) || null, created_at: str(row.created_at),
    duration_seconds: null, project: projectId ? { id: projectId, name: str(row.project_name, "Project") } : null };
}

function toSnippet(value: unknown, tagValues?: unknown): Snippet {
  const row = isRecord(value) ? value : {};
  const rawTags = Array.isArray(tagValues) ? tagValues : Array.isArray(row.tags) ? row.tags : [];
  const tags: Tag[] = rawTags.map((tag, index) => {
    const name = typeof tag === "string" ? tag : isRecord(tag) ? str(tag.name) : "";
    const id = isRecord(tag) ? str(tag.id, name) : name || String(index);
    return { id, name };
  }).filter(tag => tag.name.length > 0);
  const projectId = str(row.project_id);
  return { id: str(row.id), project_id: projectId || null, title: str(row.title, "Untitled snippet"), description: str(row.description) || null,
    code: str(row.content ?? row.code), language: str(row.language, "text"), favorite: bool(row.favorite), pinned: bool(row.pinned),
    updated_at: str(row.updated_at), tags, project: projectId ? { id: projectId, name: str(row.project_name, "Linked project") } : null };
}

function toNote(value: unknown, projectId: string): ProjectNote {
  const row = isRecord(value) ? value : {};
  return { id: str(row.id), title: str(row.title), body: str(row.content ?? row.body), created_at: str(row.created_at), updated_at: str(row.updated_at), project: { id: projectId, name: str(row.project_name, "Project") } };
}

export const api = {
  me: () => request<User>("/v1/me"),
  dashboard: async (): Promise<DashboardSummary> => request<DashboardSummary>("/v1/dashboard/stats"),
  projects: async (params: Record<string, string | number | undefined> = {}): Promise<Paginated<Project>> => {
    const supported = { ...params }; delete supported.q; delete supported.activity; delete supported.language; delete supported.deployment_state;
    const page = await request<Paginated<unknown>>(`/v1/projects${query(supported)}`);
    return { ...page, items: page.items.map(value => toProject(value)) };
  },
  project: async (id: string): Promise<ProjectDetail> => {
    const data = await request<unknown>(`/v1/projects/${encodeURIComponent(id)}`);
    const row = isRecord(data) ? data : {};
    return toProject(row.project ?? data, { github: row.github, vercel: row.vercel, activity: row.activity });
  },
  projectActivity: async (id: string, params: Record<string, string | number | undefined> = {}) => {
    const page = await request<Paginated<unknown>>(`/v1/projects/${encodeURIComponent(id)}/activity${query(params)}`);
    return { ...page, items: page.items.map(toActivity) };
  },
  projectCommits: async (id: string, params: Record<string, string | number | undefined> = {}) => {
    const page = await request<Paginated<unknown>>(`/v1/projects/${encodeURIComponent(id)}/commits${query(params)}`);
    return { ...page, items: page.items.map(value => { const row = isRecord(value) ? value : {}; return { id: str(row.id), sha: str(row.sha), message: str(row.message), author: str(row.author_name ?? row.author), committed_at: str(row.committed_at), url: str(row.html_url ?? row.url) || null }; }) };
  },
  projectDeployments: async (id: string, params: Record<string, string | number | undefined> = {}) => {
    const page = await request<Paginated<unknown>>(`/v1/projects/${encodeURIComponent(id)}/deployments${query(params)}`);
    return { ...page, items: page.items.map(toDeployment) };
  },
  projectNotes: async (id: string) => {
    const page = await request<Paginated<unknown>>(`/v1/projects/${encodeURIComponent(id)}/notes${query({ limit: 100 })}`);
    return { ...page, items: page.items.map(value => toNote(value, id)) };
  },
  createNote: async (id: string, body: Pick<ProjectNote, "title" | "body">) => toNote(await request<unknown>(`/v1/projects/${encodeURIComponent(id)}/notes`, { method: "POST", body: JSON.stringify({ title: body.title, content: body.body, note_type: "note" }) }), id),
  activity: async (params: Record<string, string | number | undefined> = {}) => {
    const { cursor, type, ...rest } = params;
    const page = await request<Paginated<unknown>>(`/v1/activity${query({ ...rest, offset: cursor === undefined ? rest.offset : cursor })}`);
    const items = page.items.map(toActivity); return { ...page, items: typeof type === "string" ? items.filter(item => item.kind === type) : items };
  },
  deployments: async (params: Record<string, string | number | undefined> = {}) => {
    const page = await request<Paginated<unknown>>(`/v1/deployments${query(params)}`);
    return { ...page, items: page.items.map(toDeployment) };
  },
  snippets: async (params: Record<string, string | number | undefined> = {}) => {
    const supported = { ...params }; delete supported.sort; delete supported.language;
    const page = await request<Paginated<unknown>>(`/v1/snippets${query(supported)}`);
    return { ...page, items: page.items.map(value => toSnippet(value)) };
  },
  snippet: async (id: string) => {
    const result = await request<unknown>(`/v1/snippets/${encodeURIComponent(id)}`);
    const row = isRecord(result) ? result : {};
    return toSnippet(row.snippet ?? result, row.tags);
  },
  createSnippet: async (body: Partial<Snippet>) => {
    const result = await request<unknown>("/v1/snippets", { method: "POST", body: JSON.stringify({ title: body.title, description: body.description, content: body.code, language: body.language, project_id: body.project?.id, favorite: body.favorite, pinned: body.pinned, tags: body.tags?.map(tag => tag.name) }) });
    return toSnippet(result);
  },
  updateSnippet: async (id: string, body: Partial<Snippet>) => {
    const current = await api.snippet(id);
    const merged = { ...current, ...body };
    const result = await request<unknown>(`/v1/snippets/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ title: merged.title, description: merged.description, content: merged.code, language: merged.language, project_id: merged.project?.id ?? merged.project_id, favorite: merged.favorite, pinned: merged.pinned, tags: merged.tags?.map(tag => tag.name) }) });
    return toSnippet(result);
  },
  deleteSnippet: (id: string) => request<void>(`/v1/snippets/${encodeURIComponent(id)}`, { method: "DELETE" }),
  snippetVersions: async (id: string) => {
    const page = await request<Paginated<unknown>>(`/v1/snippets/${encodeURIComponent(id)}/versions`);
    return { ...page, items: page.items.map(value => { const row = isRecord(value) ? value : {}; const version = num(row.version) ?? 0; return { id: String(version), version, code: str(row.content ?? row.code), created_at: str(row.created_at) }; }) as SnippetVersion[] };
  },
  integrations: async (): Promise<IntegrationStatus[]> => {
    const data = await request<unknown>("/v1/integrations");
    const row = isRecord(data) ? data : {};
    return (["github", "vercel"] as const).map(provider => {
      const item = isRecord(row[provider]) ? row[provider] : {};
      const status = str(item.status);
      return { provider, connected: bool(item.configured), account_name: null, last_synced_at: str(item.last_sync_at) || null, sync_state: status === "error" ? "error" : status === "syncing" ? "syncing" : "idle", sync_error: str(item.last_error) || null };
    });
  },
  search: async (term: string) => { const result = await request<{ items: unknown[] }>(`/v1/search${query({ q: term })}`); return result.items.map(value => { const row = isRecord(value) ? value : {}; const href = str(row.href); const projectId = str(row.project_id) || href.match(/^\/projects\/([0-9a-f-]{36})/)?.[1]; return { type: str(row.type, "project") as SearchResult["type"], id: str(row.id), title: str(row.title), subtitle: str(row.description) || undefined, project_id: projectId }; }); },
  signInUrl: (provider: "github" | "vercel" = "github") => { const raw = provider === "github" ? process.env.NEXT_PUBLIC_DEVHUB_GITHUB_AUTH_URL : process.env.NEXT_PUBLIC_DEVHUB_VERCEL_AUTH_URL; if (!raw) return null; try { const url = new URL(raw); return url.protocol === "https:" || url.hostname === "localhost" ? url.toString() : null; } catch { return null; } },
};

export default api;
