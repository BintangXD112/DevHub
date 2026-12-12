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
| `NEXT_PUBLIC_DEVHUB_API_URL` | For data and OAuth | Rust API origin, e.g. `https://api.example.com`; do not include a trailing slash. |

The API must allow credentialed requests from the frontend origin and set secure, HTTP-only session cookies. The API URL is public configuration only; never place provider credentials or tokens in any `NEXT_PUBLIC_*` variable.

## Frontend architecture

- `src/app/`: App Router pages, all within the responsive workspace shell.
- `src/components/`: navigation, accessible UI primitives, command palette, and Shiki code rendering.
- `src/lib/api/types.ts`: shared frontend contract types.
- `src/lib/api/client.ts`: the only HTTP boundary; typed endpoint methods, consistent errors, URL encoding, and credentials.

Pages use client components where the data is interactive. The API client is the production data path. Development fixtures are not included.

## Rust API contract expected by the frontend

All endpoints are under `/v1`. JSON responses use snake_case fields matching `src/lib/api/types.ts`. Collections use `{ "items": [], "next_cursor": null, "total": 0 }`; request parameters may include `limit`, `cursor`, `q`, `sort`, `type`, `language`, `activity`, `deployment_state`, `favorite`, `pinned`, and `project_id`. Errors should return a JSON object with `code` and `message` and a suitable HTTP status.

Expected endpoints:

- `GET /me`, `GET /dashboard`
- `GET /projects`, `GET /projects/{id}`, `GET /projects/{id}/activity`, `/commits`, `/deployments`, `/notes`; `POST /projects/{id}/notes`
- `GET /activity`
- `GET|POST /snippets`, `GET|PATCH|DELETE /snippets/{id}`, `GET /snippets/{id}/versions`
- `GET /integrations`, `GET /search?q=...`
- `GET /auth`, `GET /auth/github`, `GET /auth/vercel` (OAuth start URLs; callbacks and token handling remain server-side)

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
