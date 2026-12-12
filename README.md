# DevHub Frontend

DevHub is a developer workspace for repository activity, deployments, code snippets, and project notes. This repository contains the Next.js frontend; the Rust service is developed separately.

## Local development

Requirements: Node.js 20.9 or newer and pnpm.

```sh
pnpm install
cp .env.example .env.local
# Set NEXT_PUBLIC_DEVHUB_API_URL to the Rust API origin
pnpm dev
```

The app does not seed or silently substitute mock data. Without a configured API it renders an explicit connection state. Screens support loading, empty, and retryable error states.

## Environment

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_DEVHUB_API_URL` | For API data | Rust API origin, e.g. `https://api.example.com`; do not include a trailing slash. |

`NEXT_PUBLIC_DEVHUB_GITHUB_AUTH_URL` and `NEXT_PUBLIC_DEVHUB_VERCEL_AUTH_URL` are optional trusted OAuth issuer start URLs. The API must allow credentialed requests from the frontend origin and set secure, HTTP-only session cookies. The API URL is public configuration only; never place provider credentials or tokens in any `NEXT_PUBLIC_*` variable.

## Frontend architecture

- `src/app/`: App Router pages, all within the responsive workspace shell.
- `src/components/`: navigation, accessible UI primitives, command palette, and Shiki code rendering.
- `src/lib/api/types.ts`: shared frontend contract types.
- `src/lib/api/client.ts`: the only HTTP boundary; typed endpoint methods, consistent errors, URL encoding, and credentials.

Pages use client components where the data is interactive. The API client is the production data path. Development fixtures are not included.

## Rust API contract expected by the frontend

The backend serves canonical `/api/v1` endpoints and `/v1` aliases. Responses wrap payloads in `data`; paginated endpoints return arrays in `data` and paging details in `meta` with `limit`, `offset`, and sometimes `total`. Errors use `{ "error": { "code": "...", "message": "..." } }`. The client adapts those envelopes and snake_case models to the frontend types.

Expected endpoints:

- `GET /me`, `GET /dashboard/stats`
- `GET /projects`, `GET /projects/{id}`, `GET /projects/{id}/activity`, `/commits`, `/deployments`, `/notes`; `POST /projects/{id}/notes`
- `GET /activity`
- `GET|POST /snippets`, `GET|PUT|DELETE /snippets/{id}`, `GET /snippets/{id}/versions`
- `GET /integrations`, `GET /search?q=...`
- OAuth sign-in is delegated to the configured trusted issuer URLs; the Rust API validates its session cookie or bearer JWT and does not issue OAuth credentials.

The UI expects the API to expose the session user through `/me`, and integration connection and synchronization states through `/integrations`. Project issue counts can be returned on the project model; a detailed issues list is not yet assumed. Snippet version history is displayed as read-only snapshots; the API contract does not currently define restoring a prior version.

## Quality checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Vercel deployment

Import this repository/branch into Vercel, configure `NEXT_PUBLIC_DEVHUB_API_URL` for the production Rust API, and deploy. The API must configure CORS and secure cookie settings for the deployed frontend hostname. No local files or local services are required at runtime.

## Design decisions

The interface uses a compact dark workspace shell, restrained color for status, and rows for dense operational data. Integrations are explicit, summary values come only from the API, and missing backend data is not replaced with demo statistics. Shiki renders escaped highlighted code; snippet code is never executed.
