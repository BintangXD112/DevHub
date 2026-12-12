export type ActivityKind = "commit" | "push" | "pull_request" | "issue" | "deployment" | "note" | "snippet";
export type ActivityClass = "very_active" | "active" | "idle" | "dormant";
export type DeploymentState = "ready" | "building" | "error" | "canceled" | "queued" | "initializing" | "unknown";

export interface User { id: string; name: string | null; email: string | null; avatar_url?: string | null; }
export interface Project {
  id: string; name: string; full_name: string; description?: string | null; language?: string | null;
  visibility?: "public" | "private"; html_url?: string | null; default_branch?: string | null;
  last_activity_at?: string | null; activity_score?: number | null; activity_class?: ActivityClass | null;
  open_issues_count?: number | null; open_pull_requests_count?: number | null;
  github_connected?: boolean; vercel_connected?: boolean; production_state?: DeploymentState | null;
}
export interface Activity {
  id: string; kind: ActivityKind; title: string; summary?: string | null; occurred_at: string;
  project?: Pick<Project, "id" | "name" | "full_name"> | null; url?: string | null; actor?: string | null;
}
export interface Commit { id: string; sha: string; message: string; author: string; committed_at: string; url?: string | null; }
export interface Deployment {
  id: string; state: DeploymentState; environment?: string | null; branch?: string | null;
  commit_sha?: string | null; url?: string | null; created_at: string; duration_seconds?: number | null;
  project?: Pick<Project, "id" | "name"> | null;
  project_name?: string | null;
}
export interface Tag { id: string; name: string; color?: string | null; }
export interface SnippetVersion { id: string; version: number; code: string; created_at: string; }
export interface Snippet {
  id: string; project_id?: string | null; title: string; description?: string | null; code: string; language: string;
  favorite: boolean; pinned: boolean; updated_at: string; project?: Pick<Project, "id" | "name"> | null;
  tags: Tag[];
}
export interface ProjectNote { id: string; title: string; body: string; created_at: string; updated_at: string; project: Pick<Project, "id" | "name">; }
export interface DashboardSummary { projects: number; snippets: number; failed_deployments: number; activity_last_7_days: number; }
export interface IntegrationStatus { provider: "github" | "vercel"; connected: boolean; account_name?: string | null; last_synced_at?: string | null; sync_state: "idle" | "syncing" | "error"; sync_error?: string | null; }
export type SearchResult =
  | { type: "project"; id: string; title: string; subtitle?: string; project_id?: string }
  | { type: "snippet"; id: string; title: string; subtitle?: string; project_id?: string }
  | { type: "note"; id: string; title: string; subtitle?: string; project_id?: string };
export interface Paginated<T> { items: T[]; next_cursor?: string | null; total?: number; }
export interface ApiError { code: string; message: string; details?: unknown; }
export interface ProjectDetail extends Project { created_at?: string | null; updated_at?: string | null; repository_size_kb?: number | null; }
