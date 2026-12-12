# DevHub

A personal developer dashboard for tracking projects, deployments, activity, snippets, and development notes in one place.

## Overview

DevHub brings your development workflow into a single dashboard. It connects GitHub repositories with Vercel deployments, highlights projects you actively work on or have neglected, and provides a searchable home for reusable code snippets and project notes.

## Planned Features

- GitHub authentication and repository synchronization
- Project activity scoring and active/idle/dormant classification
- Unified GitHub activity timeline
- Vercel project and deployment monitoring
- Automatic GitHub repository ↔ Vercel project matching
- Failed deployment and project attention indicators
- Developer snippet manager with syntax highlighting
- Tags, favorites, pinned snippets, and snippet version history
- Project-specific developer notes and logs
- Global Ctrl/Cmd + K search
- Dark, responsive developer-focused dashboard
- Incremental background synchronization
- Production-ready deployment on Vercel

## Planned Stack

- Next.js
- TypeScript
- Tailwind CSS
- shadcn/ui
- PostgreSQL
- Drizzle ORM
- Auth.js
- GitHub API
- Vercel API
- Zod
- Shiki
- Vercel

## Status

🚧 **In development**

The repository is currently being initialized. The first production implementation will be built with a Vercel-native architecture and PostgreSQL-backed synchronization.

## Goal

Open one dashboard and immediately answer:

- What projects have I been working on lately?
- Which projects have I abandoned?
- What changed recently?
- Is production healthy?
- Which deployments failed?
- Where is that code snippet I always reuse?

---

Built as a personal developer command center.
