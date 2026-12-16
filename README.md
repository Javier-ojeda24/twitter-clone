# Twitter Clone

Full-stack Twitter/X clone built for The Flock technical challenge.

**Stack:** React 19 + Vite + Tailwind (frontend) · NestJS 12 (backend) · Prisma 7 · SQLite · pnpm workspaces (monorepo).

Bonus features: Docker (`docker compose`), image uploads (tweets and avatars) and real-time timeline updates over WebSocket.

## Table of contents

- [Quick start](#quick-start)
  - [Path A: Docker](#path-a-docker)
  - [Path B: local development](#path-b-local-development)
  - [How long does it take from zero?](#how-long-does-it-take-from-zero)
- [Runbook](#runbook-setup--operations)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Seed data](#seed-data)
  - [Run in development mode](#run-in-development-mode)
  - [Run the full test suite](#run-the-full-test-suite)
  - [Environment variables](#environment-variables)
  - [Sample credentials](#sample-credentials)
  - [Run with Docker](#run-with-docker)
  - [Feature tour](#feature-tour)
- [Technical decisions](#technical-decisions)
  - [Why this stack](#why-this-stack)
  - [Data model: timeline and follows graph](#data-model-timeline-and-follows-graph)
  - [Authentication](#authentication)
  - [Real-time updates](#real-time-updates)
  - [Image uploads](#image-uploads)
  - [Known trade-offs and limitations](#known-trade-offs-and-limitations)
- [AI tools used and how](#ai-tools-used-and-how)

## Quick start

Two copy-pasteable paths from a fresh clone to the running app. Pick one. Every step lists the command, what it does, what you should see, and the time measured for it (see [How long does it take from zero?](#how-long-does-it-take-from-zero) for the machine and the caveats). The [Runbook](#runbook-setup--operations) below is the detailed reference for each step.

Both paths use the same sample user (also listed in [Sample credentials](#sample-credentials)): email `ana@example.com` or username `ana_walker`, password `Password123!`.

### Path A: Docker

Fewest steps. You only need Git and Docker Desktop (Docker with the Compose plugin). No Node or pnpm. Port 8080 on your machine must be free.

1. Clone the repository.

   ```bash
   git clone https://github.com/Javier-ojeda24/twitter-clone.git
   cd twitter-clone
   ```

   - What it does: downloads the code and enters the folder.
   - You should see: a `twitter-clone` folder containing `docker-compose.yml`.
   - Measured: 1.4 s.

2. Build and start everything.

   ```bash
   docker compose up --build
   ```

   - What it does: builds the backend and frontend images, starts the backend (applies the migrations and the seed (only into an empty database), then the API), then starts nginx with the built frontend once the backend is healthy.
   - You should see: build output first, then backend log lines, and the command keeps running in the foreground (stop it with Ctrl+C or from another terminal with `docker compose down`).
   - Measured: 131.8 s for the cold image build (`--no-cache`), then 7.3 s until the backend is healthy, 7.5 s until the page answers and 7.7 s until login and the seeded timeline work. Cold build plus start until content is visible: 139.5 s.

3. Open <http://localhost:8080>.

   - What it does: loads the app through nginx, which proxies `/api/` to the backend.
   - You should see: the login page.

4. Log in with `ana@example.com` and `Password123!`.

   - You should see: the Home timeline with seeded tweets. Login always lands on Home (`/`).

5. Try the app.

   - Follow someone: open the Search page (or a profile at `/u/<username>`), find a user and press Follow. Their tweets then appear in your timeline.
   - Post a tweet: type in the composer on Home (1 to 280 characters) and press Post. It appears at the top.
   - See real time: open a second browser window (a private window works) and log in there as `ben@example.com` (same password). In that window follow `ana_walker`. Then post a tweet as `ana` in the first window: in the second window a banner "Show N new tweets" appears at the top of the timeline without reloading; click it to insert the tweets. More in the [Feature tour](#feature-tour).

Operations:

- Port 8080 busy: `docker-compose.yml` publishes `"8080:80"` (host port 8080, container port 80). Change the left number, for example to `"8090:80"`, and open `http://localhost:8090` instead.
- Stop and keep the data: `docker compose down`.
- Stop and fully reset (also deletes the database and uploaded images; the next `up` seeds again): `docker compose down -v`.
- Start again later without rebuilding: `docker compose up`. Measured: 6.9 s from start to content (median of 3 runs). That figure was measured before the seed became first-start-only (the seed then still re-ran, idempotently, on every start) and has not been remeasured since.

Details, persistence and limits: [Run with Docker](#run-with-docker).

### Path B: local development

Needs Git, Node.js 24.18.0 and pnpm 12.29.0 (see [Prerequisites](#prerequisites)). Run every command from the repository root. The commands work in PowerShell and in bash.

1. Clone the repository.

   ```bash
   git clone https://github.com/Javier-ojeda24/twitter-clone.git
   cd twitter-clone
   ```

   - You should see: a `twitter-clone` folder with `backend` and `frontend`.
   - Measured: 1.4 s.

2. Install the dependencies.

   ```bash
   pnpm install
   ```

   - What it does: installs both workspaces from `pnpm-lock.yaml`.
   - You should see: pnpm finishes without errors.
   - Measured: 54.1 s with an empty pnpm store (550 packages downloaded); 93.9 s with the populated default store after deleting `node_modules`.

3. Copy the example environment file.

   ```bash
   cp backend/.env.example backend/.env
   ```

   - What it does: creates `backend/.env` from the example provided in the repository (`cp` is an alias of `Copy-Item` in PowerShell). See [Environment variables](#environment-variables).
   - You should see: no output; `backend/.env` exists.
   - Measured: not measured separately.

4. Generate the Prisma client.

   ```bash
   pnpm --filter backend prisma:generate
   ```

   - What it does: creates the Prisma client in `backend/src/generated`.
   - You should see: Prisma reports that the client was generated.
   - Measured: 1.8 s.

5. Create the database.

   ```bash
   pnpm --filter backend exec prisma migrate deploy
   ```

   - What it does: creates the SQLite file and applies all migrations.
   - You should see: Prisma lists the migrations and reports that they were applied.
   - Measured: 2.2 s.

6. Seed the sample data.

   ```bash
   pnpm --filter backend seed
   ```

   - What it does: builds the backend and inserts 14 users, 72 tweets, 69 follows and 206 likes.
   - You should see: a summary and three sample logins.
   - Measured: 5.1 s the first run; 4.3 s the second run (0 created, the seed is idempotent).

7. Start the backend (terminal 1).

   ```bash
   pnpm --filter backend start:dev
   ```

   - What it does: starts the API on <http://localhost:3000> and watches for changes. Leave it running.
   - You should see: the Nest startup log; `GET /` answers 200.
   - Measured: 6.3 s until `GET /` answers 200 (min 6.3 s, median 6.3 s, max 6.4 s over 3 runs).

8. Start the frontend (terminal 2, also at the repository root).

   ```bash
   pnpm --filter frontend dev
   ```

   - What it does: starts the Vite dev server on port 5173, which proxies `/api` to the backend.
   - You should see: Vite prints the local URL.
   - Measured: the dev server answers in 0.8 s.

9. Open <http://localhost:5173> and log in with `ana@example.com` and `Password123!`.

   - You should see: the Home timeline with seeded tweets (login always lands on Home). Login plus the timeline through the Vite proxy showed content 6.6 s after the backend process started (6.5 s, 6.6 s, 6.6 s over 3 runs).
   - Then try the app as in step 5 of [Path A](#path-a-docker).

Details for each step: [Installation](#installation), [Seed data](#seed-data), [Run in development mode](#run-in-development-mode).

### How long does it take from zero?

Measured on commit 4116393; every command exited 0.

**Machine:** Windows 11 Home 10.0.26300; AMD Ryzen 5 4600G, 6 cores / 12 threads; 15.4 GB RAM (Docker Desktop was given 12 CPUs and about 8 GB); Node 24.18.0, pnpm 12.29.0, Docker 29.10.1, Compose v5.8.1. The `nginx:alpine` image was already local; `node:24-bookworm-slim` had to be pulled first (2.6 s; its layers were probably cached).

Each number was measured once, except the dev-mode start and the warm Docker restart, which are the median of 3 runs. Times vary with disk, network and antivirus.

**Local path (Path B)**

| Step | Time |
| --- | --- |
| `git clone` from GitHub (`develop`) | 1.4 s |
| `pnpm install`, empty store (cold, 550 packages downloaded) | 54.1 s |
| `pnpm install`, populated default store, `node_modules` deleted (warm) | 93.9 s |
| `prisma:generate` | 1.8 s |
| `prisma migrate deploy` (all migrations) | 2.2 s |
| Seed, first run (14 users, 72 tweets, 69 follows, 206 likes) | 5.1 s |
| Seed, second run (0 created, idempotent) | 4.3 s |
| Backend answers `GET /` = 200 in dev mode (min 6.3 / median 6.3 / max 6.4) | 6.3 s |
| Frontend dev server answers | 0.8 s |
| Login and timeline through the Vite proxy show content, counted from the start of the backend process (6.5 / 6.6 / 6.6) | 6.6 s |
| **Total, fresh clone to content on screen** (install + generate + migrate + seed + dev start, clone excluded), cold | **69.8 s** |
| **Total**, same, warm | **109.6 s** |

The warm install (93.9 s) was slower than the cold one (54.1 s). This was not investigated; it is reported as measured and the figure varies with disk and antivirus.

**Docker path (Path A)**

The test remapped the port to 8090 only because 8080 was in use on the test machine; the README keeps 8080.

| Step | Time |
| --- | --- |
| Cold image build with `--no-cache` (both images build in parallel) | 131.8 s |
| `up -d` with the images already built: backend healthy | 7.3 s |
| `up -d` with the images already built: SPA answers 200 | 7.5 s |
| `up -d` with the images already built: login and seeded timeline (measured before the seed became first-start-only; not remeasured) | 7.7 s |
| **Cold build + start until content is visible** | **139.5 s** |
| Rebuild with the images removed but the build cache warm | 24.5 s |
| Stop and start again keeping the volume (median of 3: 6.9 / 6.9 / 7.0; measured before the seed became first-start-only, not remeasured) | 6.9 s |

The slowest steps of the cold build were: backend build tools via `apt` 33.5 s, copying into the final stage 18.8 s, image export 40.8 s, backend `pnpm install` 12.3 s and frontend `pnpm install` 9.6 s. The warm-restart figures were measured before the seed became first-start-only, when the seed still re-ran (idempotently) on every start; they were not remeasured afterwards.

**Summary:** the local path takes about 70 s (cold) to 110 s (warm) from a fresh clone to content on screen. Docker takes about 2 min 20 s the very first time (cold build + start) and about 7 s on later starts.

**Not included:** installing Node, pnpm or Docker; pulling the nginx and node base images from scratch; the first Windows Defender scan; a build cache colder than `--no-cache`; Chrome/Playwright and the test suites; typing time.

## Runbook (Setup & Operations)

New here? Start with the [Quick start](#quick-start); this section is the detailed reference for the same commands.

### Prerequisites

| Tool | Version | Source of the version |
| --- | --- | --- |
| Node.js | 24.18.0 or newer (developed and verified with 24.18.0) | `engines.node` is `>=24.18.0` in the root `package.json` |
| pnpm | 12.29.0 (exact) | `packageManager` in the root `package.json` |
| Docker (only for the [Docker path](#run-with-docker)) | Docker Desktop / Docker Engine with the Compose plugin | `docker compose` |
| Google Chrome (only for the Playwright e2e tests) | any recent version | `frontend/playwright.config.ts` uses `channel: 'chrome'` (system Chrome, no browser download) |

If pnpm is not installed: `npm install -g pnpm@12.29.0` (or use Corepack).

### Installation

Run every command from the repository root. The commands work in PowerShell and in bash.

```bash
git clone https://github.com/Javier-ojeda24/twitter-clone.git
cd twitter-clone
pnpm install
cp backend/.env.example backend/.env
pnpm --filter backend prisma:generate
pnpm --filter backend exec prisma migrate deploy
```

1. `pnpm install` installs both workspaces (`backend`, `frontend`) from `pnpm-lock.yaml`.
2. `backend/.env.example` is provided in the repository; copy it to `backend/.env` (`cp` is an alias of `Copy-Item` in PowerShell). Edit it only if you need other values; see [Environment variables](#environment-variables). `.env` files are git-ignored.
3. `prisma:generate` creates the Prisma client in `backend/src/generated` (git-ignored). It needs `DATABASE_URL`, which the Prisma config reads from `backend/.env`. It is not part of `pnpm install`.
4. `prisma migrate deploy` creates the SQLite database file and applies all migrations in `backend/prisma/migrations`.

### Seed data

```bash
pnpm --filter backend seed
```

The script builds the backend (`nest build`) and runs `dist/seed/seed.main.js` against the database in `DATABASE_URL`. Migrations must already be applied (installation step 4). It prints a summary and three sample logins.

What it creates (counts taken from the seed code):

| Data | Count |
| --- | --- |
| Users | 14 (every one with the same sample password) |
| Tweets | 72, with `createdAt` spread over the last 6 days |
| Follows | 69 (every user follows and is followed by at least 2 others; reciprocal pairs included; the first two users are the most followed) |
| Likes | 206 cross-likes (never a self-like) |

Details:

- Content is deterministic: the follow graph and likes come from a fixed PRNG seed (`20260101`). Only the dates depend on the day you run it.
- It is idempotent: running it again matches users by email and does not duplicate tweets, follows or likes.
- Passwords are hashed with the real argon2 service, so logging in works.
- After the seed, log in as a seed user and the Home timeline shows content immediately.
- The seed refuses to run when `NODE_ENV` is `production` (case-insensitive, trimmed). See [limitations](#known-trade-offs-and-limitations).

### Run in development mode

Use two terminals, both at the repository root.

```bash
# terminal 1: backend, http://localhost:3000
pnpm --filter backend start:dev
```

```bash
# terminal 2: frontend, http://localhost:5173
pnpm --filter frontend dev
```

Open <http://localhost:5173>.

- The backend listens on `PORT` (default 3000) and watches for changes.
- The Vite dev server (default port 5173) proxies `/api/*` to the backend with the `/api` prefix removed, including the WebSocket (`/api/ws` to `/ws`), and proxies `/media/*` to the backend. The browser therefore talks to one origin and the HttpOnly `sid` cookie is first-party (no CORS).
- If the backend is not on `http://localhost:3000`, set `BACKEND_URL` before starting Vite (PowerShell: `$env:BACKEND_URL="http://localhost:4000"; pnpm --filter frontend dev`; bash: `BACKEND_URL=http://localhost:4000 pnpm --filter frontend dev`).
- Run the seed first (previous section) to see content.

Production-style start of the backend (after `pnpm --filter backend build`): `pnpm --filter backend start:prod`.

### Run the full test suite

All commands run from the repository root.

| Suite | Command | Needs |
| --- | --- | --- |
| Backend unit | `pnpm --filter backend test` | Prisma client generated (installation step 3) |
| Backend e2e (HTTP and WebSocket against the real app) | `pnpm --filter backend test:e2e` | Same; uses an in-memory SQLite database, no `.env` dependency |
| Backend unit + e2e with coverage | `pnpm --filter backend test:cov` | Same |
| Frontend unit (Vitest + Testing Library) | `pnpm --filter frontend test` | Nothing else |
| Playwright e2e | `pnpm --filter frontend test:e2e` | System Google Chrome; free ports 4500 and 4501; installed dependencies |
| Lint | `pnpm --filter backend lint` and `pnpm --filter frontend lint` | Nothing else |
| Build | `pnpm --filter backend build` and `pnpm --filter frontend build` | Prisma client generated (backend); `frontend build` runs `tsc -b` then `vite build` |

Notes:

- Playwright starts its own hermetic stack: it builds the backend, creates a fresh temporary SQLite database and upload directory under the OS temp dir, applies the migrations, starts the backend on port 4501 and the Vite dev server on port 4500. Nothing needs to be running before and your own database is not used. The first start can take a few minutes (timeout 180 s).
- `pnpm --filter frontend test:e2e:headed` runs the same specs with a visible browser.
- Backend `lint` uses oxlint with type-aware rules and currently reports 4 pre-existing warnings (in the seed and index specs) and no errors.

### Environment variables

`backend/.env.example` is provided; copy it to `backend/.env` (installation step 2). The variables below are the ones the code reads.

| Variable | Used by | Description | Required | Example |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | backend, Prisma CLI, seed | SQLite database. Relative paths resolve from `backend/` when you run through `pnpm --filter backend`. | Yes (backend, migrations, seed and `prisma:generate` fail without it) | `file:./dev.db` (Docker: `file:/data/app.db`) |
| `PORT` | backend | HTTP port the API listens on. | No (default `3000`) | `3000` |
| `UPLOAD_DIR` | backend | Directory where uploaded images are stored. | No (default `./uploads`, relative to the backend working directory; git-ignored) | `./uploads` (Docker: `/data/uploads`) |
| `WS_ALLOWED_ORIGINS` | backend | Comma-separated browser origins allowed to open the real-time WebSocket (`/ws` on the backend, exposed as `/api/ws` by nginx and the Vite dev server), for example `https://app.example.com`. When unset, the `Origin` header must match the request host (`X-Forwarded-Host`, then `Host`). Connections without an `Origin` header (non-browser clients) are accepted. The session cookie is always required. | No | `http://localhost:5173` |
| `NODE_ENV` | backend, seed | `production` makes the `sid` cookie `Secure` by default (see `COOKIE_SECURE`) and makes the seed refuse to run. Leave it unset for local HTTP and for the Docker demo. | No | unset |
| `COOKIE_SECURE` | backend | `true` or `false` decides explicitly whether the `sid` cookie carries `Secure` (HTTPS only), whatever `NODE_ENV` says. Unset, empty or any other value: Secure only when `NODE_ENV=production`. Docker sets `false` so login works over plain HTTP; set `true` when the app is served over HTTPS. | No | `true` |
| `TRUST_PROXY` | backend | Number of reverse-proxy hops to trust (positive integer) so `req.ip`, and therefore the login rate limiter, uses the real client address. An invalid value stops the backend at startup. It must equal the number of proxies between the client and the backend: `1` for nginx alone (what Docker sets), `2` with a TLS/HTTPS proxy in front of nginx. A wrong value makes all users share one address, so the per-address limit of 50 failures blocks logins for everyone for 15 minutes; with Docker Desktop on Windows/macOS clients may also reach nginx through a single gateway address, so the counters may be shared there too. Never set it when the backend port is reachable directly: clients could forge `X-Forwarded-For` and dodge the limiter. | No | `1` (unset: proxy not trusted) |
| `BACKEND_URL` | frontend dev server (Vite) and Playwright | Backend target of the `/api` and `/media` dev proxy. | No (default `http://localhost:3000`) | `http://localhost:3000` |
| `SEED_ON_START` | Docker backend container only | `true` seeds the sample data only when the database has no users (first start of a fresh volume); later starts leave the data alone. `false` never seeds. Set in `docker-compose.yml` (default `true`). | No | `true` |

The table covers the variables the application reads at runtime. Two more are read only by the Playwright test tooling and are never needed to run the app: `CI` (`frontend/playwright.config.ts`: when set, 2 parallel workers instead of 4 and `test.only` is forbidden) and `E2E_BACKEND_PORT` (`frontend/e2e/start-backend.mjs`: port of the throwaway backend the e2e suite starts, default `4501`).

### Sample credentials

After the seed (or in Docker, which seeds on start):

| Field | Value |
| --- | --- |
| Email | `ana@example.com` |
| Username | `ana_walker` |
| Password | `Password123!` |

Login accepts the email or the username. The other seed users follow the same pattern with the same password; the seed prints three of them (`ana@example.com`, `ben@example.com`, `chloe@example.com`). These are public sample credentials: never seed a database that is reachable by others.

### Run with Docker

Requires Docker with Compose. From the repository root:

```bash
docker compose up --build
```

Open <http://localhost:8080> and log in with the [sample credentials](#sample-credentials). No manual step is needed.

- Two services: `backend` (NestJS) and `frontend` (nginx serving the built SPA). nginx proxies `/api/` (prefix stripped, WebSocket at `/api/ws` included) and `/media/` to the backend, so the cookie stays first-party. The frontend starts after the backend healthcheck passes.
- On every start the backend container runs `prisma migrate deploy`, then the seed when `SEED_ON_START=true` (the default) and the database has no users yet, then the API.
- Persistence: the SQLite file (`/data/app.db`) and uploaded images (`/data/uploads`) live in the named volume `db-data`, so data survives `docker compose down` and restarts.
- Upload limit: images are limited to 5 MB. nginx allows request bodies up to 6 MB on `/api/` (multipart overhead) and answers a larger body with `{"message":"Image too large"}`.
- Settings (`PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `SEED_ON_START`, `COOKIE_SECURE`, `TRUST_PROXY`) are inline in `docker-compose.yml`; there is no `env_file`.

Useful commands:

```bash
docker compose logs -f
docker compose down
docker compose down -v
```

`down` stops and removes the containers and keeps the data. `down -v` also deletes the `db-data` volume: this resets the database and the uploaded images (the next `up` seeds again).

Security notes for the demo setup are in [limitations](#known-trade-offs-and-limitations) (public sample credentials, port published on all interfaces, cookie not `Secure`).

### Feature tour

1. Register at `/register` (email, username, name, password) or log in at `/login` with email or username. Routes other than login/register require a session. After a successful login you always land on the Home feed (`/`), never on the profile or on the page that sent you to the login form, and Back does not return to the login form. Opening a protected URL while logged out goes to `/login` first and then to `/`. Registration does not sign you in: it sends you to `/login`.
2. Home (`/`): compose a tweet (1 to 280 characters, optional image), see the timeline of the people you follow plus your own tweets, newest first, with a "Load more" button (cursor pagination). Delete your own tweets: a confirmation dialog ("Delete tweet?", buttons Delete and Cancel) opens first and nothing is sent until you confirm. Like and unlike with a visible counter.
3. Images: attach a JPEG, PNG or WebP (up to 5 MB) to a tweet. On your own profile you can change or remove your avatar (removing asks "Remove photo?" first); without an avatar the UI shows an initials placeholder.
4. Profile (`/u/:username`): name, bio, avatar, followers and following counts and lists, follow/unfollow button, and the user's own tweets (newest first, "Load more", like toggle, delete on your own tweets with the same confirmation, "No tweets yet" when empty). Edit your name and bio on your own profile.
   - Every date and time in the UI is formatted with `en-US` (for example "Joined December 2026"), whatever the browser language or time zone.
5. Search (`/search`): find users by name or username.
6. Real time: open the app in two browsers as two users where one follows the other. A new tweet, a deletion or a like change from the followed user reaches the other tab over one WebSocket (`/api/ws`). New tweets do not jump into the list: a banner "Show N new tweets" appears at the top of the timeline (shows "50+" above 50) and clicking it inserts them. Deleted tweets disappear immediately and like counters update in place. If the connection drops, the client reconnects with backoff (1 s doubling up to 30 s, with jitter) and resyncs the timeline silently.
7. Light/dark theme toggle and a responsive layout (mobile bottom bar below 640 px, rail on larger screens).
8. Confirmations: deleting a tweet (Home and profile), removing your photo and logging out (account menu in the rail, Log out button in the mobile bar) each open an accessible modal dialog. Cancel (focused first), Escape or a click on the backdrop close it without sending anything and focus returns to the control you used; Tab stays inside the dialog. While the request runs the confirm button is disabled and shows progress; if it fails the dialog stays open with the error so you can retry.
9. X-style look: the UI follows the dark x.com home layout (X logo, left rail with a white Post pill, centre column, right column with a rounded search box). The X logo is a trademark of X Corp and is used at the author's request. The font is the system stack that x.com itself falls back to (its own typeface is proprietary).
10. Decorative placeholders: some elements exist only to match the look of x.com and are **not functional**. They are plain elements marked `aria-disabled="true"` (no link, button or list role), never navigate, never call the API, and show neutral invented text:
    - Left rail (from 1280 px): Explore, Notifications, Follow, Chat, Calls, Grok, History, Creator Studio, Articles, Premium, More.
    - Home tabs: For you, Following, News, Sports, Politics. The timeline below is always the same one (your own tweets plus the people you follow), whatever tab looks selected.
    - Right column (from 1000 px): the cards Subscribe to Premium, Today's News, What's happening and Who to follow, with sample text and sample accounts (`@example_1`, `@example_2`).
    - The working features are Home, Search, Profile, Post, tweets, likes, follows, real-time updates and the "Show N new tweets" bar.

## Technical decisions

### Why this stack

- **NestJS + TypeScript:** modules, dependency injection, validation pipes and guards give a structure where auth, tweets, follows, likes, search, media and realtime are separate modules with their own tests.
- **React + Vite + Tailwind:** fast dev loop, mobile-first utility styling with rem-based breakpoints; the dev proxy mirrors the production nginx so the app is same-origin in both.
- **Prisma + SQLite:** a typed schema with migrations and no external database service to install, which keeps the runbook short. Prisma uses the better-sqlite3 driver adapter. SQLite fits one backend process; the cost is the single-replica limits listed below.
- **pnpm workspaces:** one lockfile and one install for both packages; scripts run with `pnpm --filter`.
- **Vitest (backend and frontend), Testing Library, Playwright:** unit and integration tests for the API and UI, plus end-to-end tests against the real backend.
- Authentication, hashing and sessions are custom (no Firebase/Supabase), as the challenge requires.

### Data model: timeline and follows graph

Models (`backend/prisma/schema.prisma`): `User`, `Session`, `Tweet`, `Follow`, `Like`.

- **Follow** is a directed edge: `followerId` follows `followingId`, `createdAt`, unique `(followerId, followingId)`. Indexes: `(followerId, createdAt)` for the following list and `(followingId, createdAt)` for the followers list, so a popular user's followers are listed in follow-date order without scanning all rows or building a temporary sort. Both foreign keys cascade on delete. Following and unfollowing are idempotent (204 either way).
- **Tweet:** `authorId`, `content`, optional `imageFile`, `createdAt`, with indexes `(authorId, createdAt)` and `createdAt`.
- **Like:** unique `(userId, tweetId)`, index on `tweetId`; likes cascade with the tweet or user. Every tweet returned by the API has `likesCount` and `likedByMe`.
- Follower, following and like counts are live `COUNT` aggregates; there are no denormalized counters.
- **Timeline** (`GET /timeline`): the tweets of the people the viewer follows plus the viewer's own, newest first (`createdAt` desc, `id` desc). Pagination is keyset (cursor), not offset: `?cursor=&limit=`, default 20, max 50, `nextCursor` is `null` on the last page. The page of tweet ids is selected with `authorId IN (followed UNION self)` in a raw SQL query (Prisma cannot express the UNION subquery), which lets SQLite use the `(authorId, createdAt)` index instead of scanning the `createdAt` index over all tweets; then the tweets, authors and like data are loaded for those ids. On the measured dataset this took a quiet viewer from about 2 ms to 0.3 ms at 50,000 tweets. Tests assert the query plans (no full `Tweet` scan for the timeline, no temp b-tree for followers).
- **Profile tweets** (`GET /users/:username/tweets`): needs a session (same guard as the timeline). Returns only the tweets authored by that user, newest first, with the same item shape as `GET /timeline` (`id`, `content`, `imageUrl`, `createdAt`, `author`, `likesCount`, `likedByMe` for the viewer) and `{items, nextCursor}`. `limit` and `cursor` follow the same rules, 400 errors and messages as `GET /timeline` (default 20, max 50). An unknown username answers `404 {"message":"User not found"}` (the lookup is case-insensitive, like the profile). Any logged-in user can read any profile's tweets, followed or not. It uses the existing `(authorId, createdAt)` index; no migration.
- **Dates:** every user-visible date or time in the frontend uses an explicit `en-US` locale (`frontend/src/lib/time.ts`), never the browser's.

### Authentication

- Custom sessions stored in the database. Login creates a `Session` row and sets an opaque random token in the cookie `sid` (HttpOnly, SameSite=Lax, `Secure` when `COOKIE_SECURE=true`, or by default when `NODE_ENV=production`: see the environment table). Only the SHA-256 of the token is stored (`Session.tokenHash`), so a database leak does not expose usable tokens.
- Passwords are hashed with argon2 (package `argon2`); the hash is never returned by the API.
- A session lasts 24 hours. Logout deletes the session row and clears the cookie.
- Login accepts email or username and answers a generic `401 {"message":"Invalid credentials"}` for any failure, so it does not reveal whether an account exists. After too many failed attempts it answers `429 {"message":"Too many login attempts"}` with a `Retry-After` header, even for the correct password (see [limitations](#known-trade-offs-and-limitations)). Registration does not create a session.
- Route protection: a guard validates the cookie on every authenticated endpoint; unknown request fields are rejected by a global validation pipe (whitelist, forbid non-whitelisted).
- No third-party auth service is used.

### Real-time updates

- **Transport:** standard WebSocket (RFC 6455) through `@nestjs/websockets` and `@nestjs/platform-ws` (`ws`), server path `/ws`, reached as `/api/ws` through nginx and the Vite dev proxy. One socket per browser tab, opened only while logged in. The channel is server to client only: client frames are capped at 1 KiB and ignored.
- **Handshake auth:** the upgrade must carry a valid `sid` cookie (same session check as the HTTP guard); otherwise it is refused with HTTP 401 and no socket opens. If an `Origin` header is present it must be allowed (`WS_ALLOWED_ORIGINS`, or the request host when unset), otherwise 403. A missing `Origin` is accepted. The socket closes with code 4401 when its session is logged out or expires, and a user keeps at most 5 sockets (the oldest closes with code 4429).
- **Events** (JSON text frames `{"type", "data"}`): `tweet.created` (the tweet as in the timeline), `tweet.deleted` (`{id}`), `like.updated` (`{tweetId, likesCount}`, the absolute count; `likedByMe` is per viewer and is never broadcast).
- **Recipients:** the followers of the tweet author plus the author, the same visibility as the timeline. Events are emitted only after the database write succeeded and only when state really changed (no event for an idempotent like or unlike, or a 404 delete). Payloads never contain email or password hash.
- **Liveness:** the server pings every 25 s and terminates a socket that misses a pong; the nginx WebSocket location uses HTTP/1.1 upgrade headers and a 120 s read timeout.
- **Single replica:** fan-out is in-process memory. A second backend replica would need a message bus. See the cost per event in [limitations](#known-trade-offs-and-limitations).
- **Shutdown:** the backend closes every socket with code 1001 on SIGTERM.

### Image uploads

- JPEG, PNG and WebP only, maximum 5 MB (5 * 1024 * 1024 bytes) per file, stored on local disk under `UPLOAD_DIR`.
- `POST /tweets` accepts `multipart/form-data` with the text field `content` (still required, same 1 to 280 rules) and an optional file field `image`; JSON bodies keep working. `PUT /users/me/avatar` (file field `avatar`) sets the avatar and `DELETE /users/me/avatar` removes it.
- The type is decided by the file content (magic bytes), never by the client's `Content-Type` or file name. Unsupported content returns 415 `{"message":"Unsupported image type"}`; a file over 5 MB returns 413 `{"message":"Image too large"}`. A rejected upload leaves no file on disk and no row change.
- Files are stored under a random 32-hex name plus the extension of the detected type. `GET /media/<name>` is public and serves only names matching `^[a-f0-9]{32}.(jpg|png|webp)$` (no path traversal), with `X-Content-Type-Options: nosniff` and a one-year immutable cache header. URLs in API bodies are same-origin paths (`/media/<name>`), in fields `imageUrl` (tweets) and `avatarUrl` (users).
- Deleting a tweet deletes its image file; replacing or removing an avatar deletes the old file. A per-user lock serializes concurrent avatar changes so no orphan files are left.
- Tweets with an image and no text are not allowed: `content` stays required.

### Known trade-offs and limitations

Each item is stated once, with its consequence.

**Authentication and sessions**

- Login is rate limited in memory: after 5 failed attempts for the same client address and identifier (case-insensitive, trimmed), or 50 failed attempts from one address in total, further attempts get `429 {"message":"Too many login attempts"}` with a `Retry-After` header until the 15-minute window slides past. Each attempt is counted before the password is checked, so a burst of parallel requests cannot exceed the limit. A successful login clears the counter of that identifier, and a request that fails for a reason other than bad credentials (for example a database error) is not counted. The counters live in the backend process: they reset on restart and are not shared between replicas, and a blocked identifier can be locked out by anyone who shares the client address.
- The client address comes from Express `trust proxy`, which is off unless `TRUST_PROXY` is set (Docker sets `1`, correct for nginx alone; a TLS/HTTPS proxy in front of nginx needs `2`). With it off or set to the wrong number of proxies, every client shares one proxy address and so one set of counters: the limit of 50 failures then blocks logins for everyone for 15 minutes. With Docker Desktop on Windows/macOS clients may also reach nginx through a single gateway address, so the counters may be shared on that setup too.
- Expired sessions are deleted only when they are presented: rows of sessions that are never used again stay in the table.
- Logout closes only the current session: other sessions of the same user (other browsers) stay valid until they expire.
- A logout that races a WebSocket handshake can leave that one socket open until the session's expiry time.
- If the backend port is exposed directly, `X-Forwarded-Host` is client-controlled and the WebSocket origin check (when `WS_ALLOWED_ORIGINS` is unset) can be satisfied by a forged header. nginx overwrites it. When `WS_ALLOWED_ORIGINS` is unset the origin check also ignores the scheme.
- `OptionalSessionGuard` (public profile) propagates database errors, so a request carrying a `sid` cookie gets a 5xx if the database fails.

**Seed and Docker demo**

- The seed refuses to run only when `NODE_ENV` is `production` (compared case-insensitively and trimmed). With `NODE_ENV` unset or any other value it runs, and it inserts 14 accounts with the public password `Password123!` into whatever `DATABASE_URL` points to. Do not run it against a real database.
- `docker compose` seeds those public sample credentials on the first start (empty database) and publishes port 8080 on all host interfaces. It is meant for a local demo; to harden it set `SEED_ON_START` to `"false"`, `COOKIE_SECURE` to `"true"` behind HTTPS, and bind the port to loopback (`"127.0.0.1:8080:80"`).
- The Docker setup does not set `NODE_ENV=production` (the seed would refuse to run), so the session cookie flag comes from `COOKIE_SECURE`, which compose sets to `"false"`: login works over plain HTTP and the cookie is not `Secure`. Set it to `"true"` before serving the app over HTTPS or over a network.
- The backend healthcheck only proves the API process answers `GET /`; it does not touch the database.
- The container exits with code 143 on SIGTERM although every WebSocket closes with 1001 and the stop is graceful (about 0.4 s). Nest re-raises the original signal after its shutdown handlers.
- A non-empty root-owned volume would make writes fail (not verified).
- The `.env*` exclusion in `.dockerignore` was checked by inspection only.

**Data and API**

- `POST /tweets` has no idempotency key: a client that retries a request can create a duplicate tweet (and a duplicate image file).
- Deleting a tweet takes two queries (lookup, then delete scoped to the author); the scope on the second query is a race guard.
- Tweet and like ids are limited to 2^31 - 1 (Prisma `Int`).
- No logging or metrics on the write path.
- Tweet content is stored raw; the frontend renders it as text, never HTML.
- The profile response depends on the viewer (`isFollowing`) and has no `Vary: Cookie`; a shared cache in front of it would be unsafe.
- The array form of a query parameter, such as `limit[]=5`, is ignored (200) instead of rejected (400); a repeated plain parameter such as `limit=1&limit=2` is rejected (400). A followers cursor also works on the following list.
- Search uses SQLite `LIKE`, which case-folds ASCII only: accented letters match case-sensitively. Search has no cursor; it returns at most 50 users.
- The timeline `IN (...)` subquery still costs more as the tweets of the followed authors grow; the next step would be a per-author merge or fan-out on write. A forged cursor at or after year 10000 means "everything is older".
- Counts are live `COUNT` aggregates and the profile does up to 3 sequential queries.

**Uploads and media**

- Uploads are buffered in memory (multer memory storage) with no cap on concurrent uploads and no container memory limit: many simultaneous 5 MB uploads use that much memory.
- A file that is both a valid image and another format (polyglot) is stored and served with the stored type and `nosniff`.
- `/media` has no `Range` or `ETag` support.
- A foreign file or symlink placed in the upload directory by someone with disk access would be served if its name matches the pattern.
- A crash between writing the file and writing the row leaves an orphan file.

**Real time**

- Fan-out is in-process for one backend replica. Each event scans the author's followers in the database, and bursts of likes on one tweet are not coalesced: each like sends an event. Cost per event is proportional to the number of followers.
- Only the Home timeline reacts to events; the profile tweet list is not live (it loads when the page opens and on "Load more").

**Tests**

- Playwright needs a system Chrome and fixed free ports 4500 and 4501.
- The Docker images were built and run on Windows with Docker Desktop during development; no other platform was tested.

## AI tools used and how

This section is written from the project's working log and repository history.

- **Assistant:** Claude (Anthropic), used through the Gentle Shell / Pi coding-agent harness, for planning, implementation, tests, reviews and documentation, including this README.
- **Organic Driven Development:** each feature starts from a spec and task document (`odd/tasks/twitter-clone.md`) with numbered specs (S1...), tasks (T1...) and a dated log of decisions. Work was done on one branch per task (git flow: `main` / `develop` / `feature/*`, merges with `--no-ff`, Conventional Commits).
- **Subagents:** the main agent delegated exploration, implementation (scoped to allowed files), and independent verification (probing the running code, mutation checks, differential comparisons against the base commit) to separate agents.
- **Native multi-lens code review:** risky changes (authentication, tweets/ownership, follows, timeline index, seed, Docker, image uploads, WebSocket) went through the harness's native review with risk, reliability and resilience lenses. The non-blocking findings are the source of most items in the limitations list above.
- **Test-first:** behavior changes were written with a failing test first where a deterministic test applied.
- **Engram:** a persistent memory tool used to keep decisions and resume state between sessions.
- **Human decisions:** the author answered the product and technical decisions (stack, authentication choices, session length, which bonus features, WebSocket vs SSE, the 5 MB limit, the follow API and timeline behavior, merges and pushes) and approved every merge into `develop` and every push. The agent proposed defaults where the author did not specify and recorded them as such in the spec document.
- **Limits of verification:** Docker, the WebSocket flow and the clean-clone path were verified by running them; the remaining claims in this README come from the code and configuration.
