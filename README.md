# Twitter Clone

Full-stack Twitter/X clone built for The Flock technical challenge.

**Stack:** React (frontend) · NestJS (backend) · Prisma · SQLite · pnpm workspaces (monorepo).

> Status: work in progress. This README is filled in progressively, feature by feature.
> The Runbook below is completed and verified from a clean clone before delivery.

## Runbook (Setup & Operations)

### Prerequisites

- Node.js 24.18.0
- pnpm 12.29.0

_Full list is confirmed when the scaffolding lands._

### Installation

_TODO_

### Seed data

_TODO_

### Run in development mode

_TODO_

### Run the full test suite

_TODO_

### Environment variables

_TODO (a `.env.example` file is provided)._

- `WS_ALLOWED_ORIGINS` (backend, optional): comma-separated browser origins allowed to open the real-time WebSocket
  (`/ws` on the backend, exposed as `/api/ws` by nginx and the Vite dev server), for example `https://app.example.com`.
  When unset, the `Origin` header must match the request host (`X-Forwarded-Host`, then `Host`). Connections without an
  `Origin` header (non-browser clients) are accepted. The session cookie is always required.

### Sample credentials

_TODO (defined by the seed)._

## Technical decisions

_TODO: stack rationale, timeline and follows modeling, authentication, trade-offs and limitations, AI tooling usage._
