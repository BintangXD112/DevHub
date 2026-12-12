# DevHub

DevHub tracks GitHub repositories, project activity, Vercel deployments, snippets, and project notes in a personal workspace.

## Architecture

The Next.js App Router application lives in `frontend/`. Rust and Axum own the API, GitHub OAuth, provider synchronization, and PostgreSQL access. Browser requests use same-origin `/api/v1` routes, which Next.js rewrites to the Rust API. PostgreSQL holds all durable state. The API starts as a local Tokio server or runs in the Vercel Rust function at `api/index.rs`.

See [the API contract](openapi.yaml) for routes and payloads, and [operations](docs/OPERATIONS.md) for deployment, security, and synchronization behavior.

## Local development

1. Install PostgreSQL 15 or newer, Rust stable, Node.js 22 or newer, and pnpm.
2. Create an empty PostgreSQL database. Copy `.env.example` to `.env` and set its database URL and secrets. The database role needs permission to create the `devhub` schema or ownership of a precreated schema.
3. Register a GitHub OAuth app for local development. Set its callback to `http://localhost:3000/api/v1/auth/github/callback` and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in the Rust environment.
4. Run `cargo run --bin devhub-server` from the repository root. SQLx applies both migrations within the `devhub` schema at startup.
5. Copy `frontend/.env.example` to `frontend/.env.local`. Run `pnpm --dir frontend install --frozen-lockfile`, then `pnpm --dir frontend dev`. Open `http://localhost:3000`.
6. Sign in with GitHub and use **Settings → Import and sync repositories**. For deployments, add a Vercel access token and optional team ID, then sync. DevHub can match by GitHub repository. Map unmatched imports in the project's **Settings**.

## Environment

| Variable | Location | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Rust | PostgreSQL URL. Enable TLS for hosted databases. |
| `APP_URL` | Rust | Exact browser origin, including scheme, without a trailing slash. |
| `CORS_ALLOWED_ORIGINS` | Rust | Exact browser origin for cookie write checks. Set it to `APP_URL` for a single frontend. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Rust | OAuth app credentials. The callback is under `APP_URL`. |
| `INTEGRATION_ENCRYPTION_KEY` | Rust | Base64-encoded 32-byte secret. Generate with `openssl rand -base64 32`. |
| `AUTH_JWT_SECRET`, `JWT_ISSUER` | Rust | Server-side bearer client settings. Set an independent secret of at least 32 bytes. Default issuer is `devhub`. |
| `CRON_SECRET` | Rust | Independent secret of at least 32 bytes. Set it in the API Vercel project so Vercel Cron sends it. |
| `PORT`, `RUST_LOG` | Rust | Local port defaults to 8080. Log level defaults to `info`. |
| `DEVHUB_API_ORIGIN` | Next.js | Exact Rust API origin used at build time for rewrites. Set an HTTPS origin on Vercel. |

## Checks

```sh
cargo fmt --all -- --check
cargo check --locked
cargo clippy --locked --all-targets --all-features -- -D warnings
cargo test --locked
cargo test --locked -- --ignored
pnpm --dir frontend lint
pnpm --dir frontend typecheck
pnpm --dir frontend test
pnpm --dir frontend build
```

The PostgreSQL integration test requires exported backend environment variables and a disposable database. It applies migrations and writes test records. The production frontend build gets its API origin from the build environment.
