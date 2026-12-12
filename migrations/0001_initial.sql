CREATE TABLE users (
    id uuid PRIMARY KEY,
    email text UNIQUE,
    display_name text,
    avatar_url text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
    description text,
    color text,
    archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, user_id)
);
CREATE INDEX projects_user_updated_idx ON projects(user_id, updated_at DESC);

CREATE TABLE github_repositories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid,
    github_id bigint NOT NULL,
    owner text NOT NULL,
    name text NOT NULL,
    full_name text NOT NULL,
    description text,
    visibility text NOT NULL CHECK (visibility IN ('public','private','internal')),
    default_branch text,
    primary_language text,
    topics text[] NOT NULL DEFAULT '{}',
    html_url text NOT NULL,
    created_at_provider timestamptz,
    updated_at_provider timestamptz,
    pushed_at timestamptz,
    open_issues_count integer NOT NULL DEFAULT 0,
    last_synced_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, github_id),
    UNIQUE (id, user_id),
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE SET NULL (project_id)
);
CREATE INDEX github_repositories_user_push_idx ON github_repositories(user_id, pushed_at DESC NULLS LAST);

CREATE TABLE vercel_projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid,
    provider_project_id text NOT NULL,
    name text NOT NULL,
    framework text,
    git_repo text,
    production_domain text,
    last_synced_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, provider_project_id),
    UNIQUE (id, user_id),
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE SET NULL (project_id)
);
CREATE INDEX vercel_projects_user_idx ON vercel_projects(user_id);

CREATE TABLE commits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    repository_id uuid NOT NULL,
    sha text NOT NULL,
    message text NOT NULL,
    author_name text,
    author_email text,
    committed_at timestamptz NOT NULL,
    html_url text NOT NULL,
    additions integer,
    deletions integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (repository_id, sha),
    FOREIGN KEY (repository_id, user_id) REFERENCES github_repositories(id, user_id) ON DELETE CASCADE
);
CREATE INDEX commits_user_time_idx ON commits(user_id, committed_at DESC);

CREATE TABLE deployments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vercel_project_id uuid NOT NULL,
    provider_deployment_id text NOT NULL,
    state text NOT NULL CHECK (state IN ('READY','BUILDING','ERROR','CANCELED','QUEUED','INITIALIZING','UNKNOWN')),
    target text,
    url text,
    source text,
    commit_sha text,
    commit_message text,
    error_message text,
    created_at_provider timestamptz NOT NULL,
    ready_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, provider_deployment_id),
    FOREIGN KEY (vercel_project_id, user_id) REFERENCES vercel_projects(id, user_id) ON DELETE CASCADE
);
CREATE INDEX deployments_user_time_idx ON deployments(user_id, created_at_provider DESC);
CREATE INDEX deployments_attention_idx ON deployments(user_id, state) WHERE state IN ('ERROR','CANCELED');

CREATE TABLE activities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid,
    source text NOT NULL CHECK (source IN ('github','vercel','note','snippet','system')),
    activity_type text NOT NULL,
    title text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}',
    occurred_at timestamptz NOT NULL,
    external_url text,
    dedupe_key text,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE CASCADE,
    UNIQUE (user_id, dedupe_key)
);
CREATE INDEX activities_user_time_idx ON activities(user_id, occurred_at DESC, id);
CREATE INDEX activities_project_time_idx ON activities(project_id, occurred_at DESC);

CREATE TABLE snippets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid,
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    description text,
    content text NOT NULL CHECK (length(content) <= 1000000),
    language text,
    favorite boolean NOT NULL DEFAULT false,
    pinned boolean NOT NULL DEFAULT false,
    copy_count bigint NOT NULL DEFAULT 0,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, user_id),
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE SET NULL (project_id)
);
CREATE INDEX snippets_user_updated_idx ON snippets(user_id, updated_at DESC);
CREATE INDEX snippets_user_pinned_idx ON snippets(user_id, pinned DESC, updated_at DESC);

CREATE TABLE snippet_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    snippet_id uuid NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
    version integer NOT NULL,
    title text NOT NULL,
    description text,
    content text NOT NULL,
    language text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (snippet_id, version)
);

CREATE TABLE tags (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, name),
    UNIQUE (id, user_id)
);
CREATE TABLE snippet_tags (
    snippet_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (snippet_id, tag_id),
    FOREIGN KEY (snippet_id, user_id) REFERENCES snippets(id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id, user_id) REFERENCES tags(id, user_id) ON DELETE CASCADE
);
CREATE INDEX snippet_tags_user_idx ON snippet_tags(user_id, tag_id);

CREATE TABLE project_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id uuid NOT NULL,
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    content text NOT NULL CHECK (length(content) <= 100000),
    note_type text NOT NULL DEFAULT 'note' CHECK (note_type IN ('decision','todo','discovery','note')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id) ON DELETE CASCADE
);
CREATE INDEX project_notes_project_time_idx ON project_notes(project_id, created_at DESC);

CREATE TABLE integration_settings (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('github','vercel')),
    status text NOT NULL DEFAULT 'not_configured',
    access_token_ciphertext bytea,
    team_id text,
    last_sync_at timestamptz,
    last_error text,
    cursor jsonb NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, provider)
);
CREATE TABLE sync_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('github','vercel')),
    status text NOT NULL CHECK (status IN ('running','succeeded','failed')),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    error_message text,
    stats jsonb NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX sync_job_single_running ON sync_jobs(user_id, provider) WHERE status = 'running';
CREATE INDEX sync_jobs_user_time_idx ON sync_jobs(user_id, started_at DESC);
