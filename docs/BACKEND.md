# DevHub backend

## Architecture

The backend is a Rust 2024 crate. Axum owns the versioned HTTP routes; SQLx talks to PostgreSQL; Reqwest calls the GitHub and Vercel REST APIs. `src/lib.rs` contains the application router and shared request handlers, `src/config.rs` validates runtime configuration, and `src/activity_score.rs` implements an isolated scoring function.

The same router runs locally with Tokio (`src/main.rs`) and on Vercel's official Rust function runtime (`api/index.rs`, `VercelLayer`). Vercel initializes the function on demand. PostgreSQL is the only durable store. A small pool and a warm-instance connection are cached only for the life of a function instance. Scheduled synchronization uses Vercel Cron; no daemon or local file storage is required. The Rust runtime is currently documented by Vercel as beta and supports Rust API functions and Axum through its template/runtime layer: [Rust runtime](https://vercel.com/docs/functions/runtimes/rust), [official Axum example](https://github.com/vercel/examples/tree/main/rust/axum).

The project activity engine applies a 14-day half-life to weighted commits, pull requests, issues, successful or failed deployments, notes, and snippets. Scores are capped at 100; classifications are `VERY_ACTIVE` (70+), `ACTIVE` (35–69), `IDLE` (10–34), and `DORMANT` (below 10). Project detail returns both the score and classification.

## Local setup

1. Install stable Rust and PostgreSQL 15 or newer.
2. Copy `.env.example` to `.env`, fill the required secrets and database URL, and keep `.env` out of Git.
3. Set `DATABASE_URL` to a PostgreSQL database. SQLx applies `migrations/` at startup inside the dedicated `devhub` schema; existing objects in `public` are left untouched.
4. Start the API with `cargo run --bin devhub-server`. It listens on `PORT` (default `8080`).
5. Send a signed HS256 JWT in `Authorization: Bearer <token>` or in a secure, HTTP-only `__Host-devhub_session` cookie to protected routes. Its `sub` must be a UUID, `iss` must match `JWT_ISSUER`, and it must have a future `exp`. Optional `email` and `name` claims update the local user profile. JWTs must be issued by a trusted server-side auth component; never sign tokens in browser code.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string; use TLS for hosted databases. |
| `AUTH_JWT_SECRET` | Yes | HS256 signing key shared with the trusted token issuer; at least 32 characters. |
| `JWT_ISSUER` | No | Expected JWT issuer; defaults to `devhub`. |
| `INTEGRATION_ENCRYPTION_KEY` | Yes | Standard base64 encoding of exactly 32 random bytes, used for AES-256-GCM integration token encryption. Generate with `openssl rand -base64 32`. |
| `CRON_SECRET` | Yes | Independent random secret for scheduled synchronization; at least 32 characters. |
| `CORS_ALLOWED_ORIGINS` | No | Comma-separated exact browser origins; default is no cross-origin browser access. |
| `APP_URL` | No | Canonical frontend URL for deployment configuration/documentation. |
| `PORT` | No | Local HTTP port; defaults to `8080`. |
| `RUST_LOG` | No | Tracing filter; defaults to `info`. |

## Database and migrations

`migrations/0001_initial.sql` creates users, owned projects, provider mappings, commits, deployments, unified activities, snippets and versions, tags and relationships, notes, integration settings, and sync jobs. Constraints enforce ownership on project/repository/deployment relationships. User deletion cascades to owned records. Data from providers is normalized into columns; raw provider payloads are not persisted.

Migrations run at process/function initialization through `sqlx::migrate!()`. The connection pool creates the `devhub` schema if needed and sets `search_path` to `devhub, public`, so DevHub tables and SQLx migration bookkeeping stay isolated from unrelated application tables. For a manual migration check, run `sqlx migrate info --database-url "$DATABASE_URL"`. The backend uses SQLx parameter binding for all data values. Dynamic project sort clauses are selected from fixed allowlists.

## Integrations and synchronization

Use `PUT /api/v1/integrations/github` and `PUT /api/v1/integrations/vercel` to save provider tokens. Tokens are encrypted before storage and never returned by API responses or logged. The optional Vercel `team_id` can be supplied with the token. `DELETE /api/v1/integrations/{provider}` removes the token. Changing `INTEGRATION_ENCRYPTION_KEY` makes saved tokens unreadable; re-enter integrations after key rotation.

`POST /api/v1/sync/github` imports accessible repositories, recent commits, pull requests, and issues. `POST /api/v1/sync/vercel` imports projects and recent deployment state. Provider records are incrementally upserted and activities are deduplicated. Provider rate limits and outages produce a redacted error and preserve existing cached data. `sync_jobs` prevents overlapping jobs per user/provider. A synchronization state is visible at `GET /api/v1/integrations`.

Vercel Cron calls `GET /api/v1/sync` hourly in production. It must send `Authorization: Bearer $CRON_SECRET`; Vercel injects this header when the environment variable is set. The handler is also callable with POST for controlled manual cron invocation. Per-provider sync buttons remain user-JWT protected.

## Authentication and security

Authentication is delegated to a trusted JWT issuer, such as the frontend's server-side auth provider. The backend accepts only HS256 bearer tokens signed with the configured server-only secret, or the same token in `__Host-devhub_session`/`devhub_session` cookies. Cookie-authenticated writes require an exact configured `Origin` to limit CSRF. Set session cookies `Secure`, `HttpOnly`, and an appropriate `SameSite` policy. No registration endpoint trusts a caller-supplied user ID. Every resource query is scoped by the token subject; provider credentials are encrypted per user with AES-256-GCM. CORS allows only explicit origins. Responses include `nosniff`, frame denial, and a strict referrer policy. Input length and enum validation is applied to write endpoints, request bodies are capped near 1 MiB, and third-party links are accepted only for HTTPS GitHub or Vercel hosts. Snippet contents are stored and searched as inert text and are never executed.

Do not enable SQLx query logging with bind values in production. Configure TLS for PostgreSQL and restrict the database role to the DevHub database. Keep JWT, cron, and encryption keys separate and rotate them under a planned process. Vercel Rust runtime is in beta; validate deployment behavior on the target Vercel project before production rollout.

## API contract

Canonical routes are under `/api/v1`; `/v1/*` aliases are also served for the frontend. Except health, they require a bearer JWT or the `__Host-devhub_session`/`devhub_session` cookie. Successful JSON responses use `{ "data": ... }`; list routes include `meta` with `limit`, `offset`, and when calculated `total`. `limit` is clamped to 1–100 (search 1–50), and `offset` cannot be negative. Errors use `{ "error": { "code": "...", "message": "..." } }`. A delete without a response body returns `204`.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | No | Health check. |
| GET | `/api/v1/me` | JWT | Current signed-in user. |
| GET, POST | `/api/v1/projects` | JWT | List or create projects. List accepts `limit`, `offset`, `sort` (`name`, `created_at`, `updated_at`), `order` (`asc`, `desc`), `archived`. |
| GET, PUT, DELETE | `/api/v1/projects/{id}` | JWT | Read, replace editable project fields, or delete a project. |
| GET | `/api/v1/projects/{id}/activity` | JWT | Chronological project activity. |
| GET | `/api/v1/projects/{id}/commits` | JWT | Paginated commits for the project's linked repository. |
| GET | `/api/v1/projects/{id}/deployments` | JWT | Paginated project deployments. |
| GET, POST | `/api/v1/projects/{id}/notes` | JWT | List or create project notes. `note_type`: `decision`, `todo`, `discovery`, `note`. |
| PUT, DELETE | `/api/v1/notes/{id}` | JWT | Update or delete an owned note. |
| PUT | `/api/v1/projects/{id}/vercel` | JWT | Map an imported Vercel provider project ID to the project. Body: `{ "vercel_project_id": "provider-id" }`. |
| GET | `/api/v1/activity` | JWT | Global chronological activity; accepts `limit`, `offset`. |
| GET | `/api/v1/dashboard/stats` | JWT | Counts for projects, snippets, failed deployments, and seven-day activity. |
| GET, POST | `/api/v1/snippets` | JWT | List or create snippets. Filters: `q`, `tag`, `project_id`, `favorite`, `pinned`, `limit`, `offset`. |
| GET, PUT, DELETE | `/api/v1/snippets/{id}` | JWT | Read, versioned update, or delete an owned snippet. |
| GET | `/api/v1/snippets/{id}/versions` | JWT | Paginated version history. |
| POST | `/api/v1/snippets/{id}/copy` | JWT | Increment and return copy count. |
| GET | `/api/v1/tags` | JWT | List tags with snippet counts. |
| GET | `/api/v1/deployments` | JWT | List owned deployments. Filters: `project_id`, `state`, `limit`, `offset`. |
| GET | `/api/v1/search?q=...` | JWT | Command-palette search across projects, snippets, and notes. |
| GET | `/api/v1/integrations` | JWT | Integration configuration and last-sync status; never returns credentials. |
| PUT, DELETE | `/api/v1/integrations/{github\|vercel}` | JWT | Save `{ "access_token": "...", "team_id": "..." }` or disconnect. |
| POST | `/api/v1/sync/github` | JWT | Manually import/refresh GitHub records. |
| POST | `/api/v1/sync/vercel` | JWT | Manually import/refresh Vercel records. |
| GET, POST | `/api/v1/sync` | Cron secret | Run scheduled synchronization across configured accounts. |

See `openapi.yaml` for machine-readable route and schema details.

## Vercel deployment

Connect the repository to Vercel with the root directory at the repository root. The official Rust runtime builds `api/index.rs` and its binary; the Vercel Axum layer adapts the router to function requests. `vercel.json` rewrites `/api/v1/*` to that function and schedules the hourly cron. Set all required secrets from the environment table in Vercel project settings, including a hosted PostgreSQL URL reachable from Vercel. Set `CORS_ALLOWED_ORIGINS` to the deployed frontend origin. Cron jobs run only on production deployments. The function has a configured 60-second maximum duration; large provider accounts may need a lower per-invocation batch or a queued continuation.

## Quality checks

Run `cargo fmt --all -- --check`, `cargo check`, `cargo clippy --all-targets --all-features -- -D warnings`, and `cargo test`. Tests cover the activity score bands, recency decay, and future timestamp handling. A live PostgreSQL database is needed for migration and integration/API tests.
