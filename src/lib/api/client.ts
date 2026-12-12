import { z } from "zod";
import type { Activity, Commit, DashboardSummary, Deployment, IntegrationStatus, Paginated, Project, ProjectDetail, ProjectNote, SearchResult, Snippet, SnippetVersion, User } from "./types";

const apiErrorSchema = z.object({ code: z.string().optional(), message: z.string().optional() }).passthrough();
const apiBase = process.env.NEXT_PUBLIC_DEVHUB_API_URL?.replace(/\/$/, "");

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
    const body: unknown = await response.json().catch(() => ({}));
    const parsed = apiErrorSchema.safeParse(body);
    throw new ApiClientError(parsed.success ? parsed.data.message ?? `Request failed (${response.status}).` : `Request failed (${response.status}).`, response.status, parsed.success ? parsed.data.code ?? "request_failed" : "request_failed");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const q = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") search.set(key, String(value)); });
  const str = search.toString(); return str ? `?${str}` : "";
};

export const api = {
  me: () => request<User>("/v1/me"),
  dashboard: () => request<DashboardSummary>("/v1/dashboard"),
  projects: (params: Record<string, string | number | undefined> = {}) => request<Paginated<Project>>(`/v1/projects${q(params)}`),
  project: (id: string) => request<ProjectDetail>(`/v1/projects/${encodeURIComponent(id)}`),
  projectActivity: (id: string, params: Record<string, string | number | undefined> = {}) => request<Paginated<Activity>>(`/v1/projects/${encodeURIComponent(id)}/activity${q(params)}`),
  projectCommits: (id: string, params: Record<string, string | number | undefined> = {}) => request<Paginated<Commit>>(`/v1/projects/${encodeURIComponent(id)}/commits${q(params)}`),
  projectDeployments: (id: string, params: Record<string, string | number | undefined> = {}) => request<Paginated<Deployment>>(`/v1/projects/${encodeURIComponent(id)}/deployments${q(params)}`),
  projectNotes: (id: string) => request<Paginated<ProjectNote>>(`/v1/projects/${encodeURIComponent(id)}/notes`),
  createNote: (id: string, body: Pick<ProjectNote, "title" | "body">) => request<ProjectNote>(`/v1/projects/${encodeURIComponent(id)}/notes`, { method: "POST", body: JSON.stringify(body) }),
  activity: (params: Record<string, string | number | undefined> = {}) => request<Paginated<Activity>>(`/v1/activity${q(params)}`),
  deployments: (params: Record<string, string | number | undefined> = {}) => request<Paginated<Deployment>>(`/v1/deployments${q(params)}`),
  snippets: (params: Record<string, string | number | undefined> = {}) => request<Paginated<Snippet>>(`/v1/snippets${q(params)}`),
  snippet: (id: string) => request<Snippet>(`/v1/snippets/${encodeURIComponent(id)}`),
  createSnippet: (body: Partial<Snippet>) => request<Snippet>("/v1/snippets", { method: "POST", body: JSON.stringify(body) }),
  updateSnippet: (id: string, body: Partial<Snippet>) => request<Snippet>(`/v1/snippets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSnippet: (id: string) => request<void>(`/v1/snippets/${encodeURIComponent(id)}`, { method: "DELETE" }),
  snippetVersions: (id: string) => request<Paginated<SnippetVersion>>(`/v1/snippets/${encodeURIComponent(id)}/versions`),
  integrations: () => request<IntegrationStatus[]>("/v1/integrations"),
  search: (query: string) => request<SearchResult[]>(`/v1/search${q({ q: query })}`),
  signInUrl: () => apiBase ? `${apiBase}/v1/auth` : null,
};
