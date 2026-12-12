# DevHub operations

## Vercel projects

Use two projects from this repository. Set the API project's root to the repository root and select the Other framework preset. The first-party Vercel Rust runtime builds `api/index.rs` from `Cargo.toml`. The API project's `vercel.json` rewrites requests to the function and schedules daily synchronization at 00:00 UTC. The daily schedule works on Hobby. [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)

Set the web project's root to `frontend` and select Next.js. Set `DEVHUB_API_ORIGIN` to the canonical HTTPS origin of the API project. Its browser-facing API route uses the Next.js rewrite. Set the API's `APP_URL` and `CORS_ALLOWED_ORIGINS` to the web project's canonical URL. Register that URL plus `/api/v1/auth/github/callback` in the production GitHub OAuth app. Set a separate OAuth app and database for staging if testing authentication on a preview hostname.

Use a PostgreSQL 15+ connection reachable from the API Vercel region. SQLx uses named prepared statements and an advisory migration lock. Choose a direct or pooled connection mode that supports both and size the pool budget for concurrent function instances. Deploy schema changes against an isolated database before production. The Rust runtime is in beta. Verify rewrite path and query forwarding, redirects, session cookies, and cron on a deployed staging target. [Vercel Rust runtime](https://vercel.com/docs/functions/runtimes/rust)

## Authentication and data ownership

OAuth uses GitHub authorization code exchange with PKCE and an expiring state cookie. The stable GitHub user ID maps to the local user. The server stores a SHA-256 digest of the browser session token, expires browser sessions after seven days, and deletes them on logout. Browser cookies are HttpOnly and SameSite=Lax. HTTPS uses Secure host-only cookies. Cookie-authenticated writes require an exact allowed Origin. Server-side bearer clients can use HS256 with a UUID subject, configured issuer, and expiration.

Private repository import uses the GitHub OAuth `repo` scope. This scope grants broader privileges than the API uses, so protect the OAuth app and token encryption key. Provider tokens are AES-256-GCM encrypted at rest. Integration responses expose connection and sync status. Do not log headers, credentials, OAuth query strings, or database bind values. Rotating the integration key requires reconnecting providers.

Ownership is enforced in handler queries and composite database foreign keys. SQL uses bound values and fixed sort identifiers. Provider outbound calls use HTTPS with redirects disabled. Provider links are host-validated before storage. Snippet and note bodies are inert text.

## Synchronization

Manual GitHub and Vercel sync use the authenticated user's saved credential. Settings continues each batch automatically while the page is open. A paused or interrupted sync resumes from its last completed batch. GitHub saves up to 100 accessible repositories from the current catalog page before fetching activity in batches of eight. Private and organization repositories depend on the access granted to the saved credential.

Vercel Cron sends a separate bearer secret to `GET /api/v1/sync`. A cron invocation selects up to four configured provider connections by oldest attempt. A database lease prevents overlap per account and provider. Expired leases can be reclaimed after two minutes. Provider work is capped at 40 seconds per job. Failures preserve previously cached data. GitHub activity and Vercel deployments are sampled from recent provider history. Deep historical backfill is outside the current sync scope.

Project activity uses a 14-day half-life. The score is capped at 100. `VERY_ACTIVE` starts at 70, `ACTIVE` at 35, `IDLE` at 10, and lower scores are `DORMANT`. Unified activity includes GitHub commits, issues, pull requests, deployment events, notes, and snippet creation.
