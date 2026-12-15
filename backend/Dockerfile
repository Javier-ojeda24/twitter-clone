# Backend image. Build context MUST be the repo root:
#   build: { context: ., dockerfile: backend/Dockerfile }
# Debian slim (glibc): argon2 and better-sqlite3 use prebuilt glibc binaries.

# ---- build stage: toolchain only here, as a fallback if better-sqlite3's prebuilt
# binary cannot be downloaded (it then compiles with node-gyp).
FROM node:24-bookworm-slim AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# Exact pnpm from the root package.json "packageManager" (pnpm@12.29.0).
RUN npm install -g pnpm@12.29.0
WORKDIR /app

# Manifests first so the dependency layer is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
# Full install (prisma CLI is a devDependency and migrations run at container start).
# argon2 is listed as `false` in pnpm-workspace.yaml allowBuilds: it ships a prebuilt
# binary and needs no build script, and listing it keeps pnpm 12 from failing the
# install with ERR_PNPM_IGNORED_BUILDS.
RUN pnpm install --frozen-lockfile --filter backend...

COPY backend backend
# prisma generate reads DATABASE_URL only to satisfy prisma.config.ts; this is a
# build-time placeholder, not a secret, and is not kept in the final image.
RUN DATABASE_URL=file:/tmp/build-placeholder.db pnpm --filter backend prisma:generate \
 && pnpm --filter backend build

# ---- runtime stage
FROM node:24-bookworm-slim
# openssl: needed by the Prisma schema engine (migrate deploy) on slim images.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV PORT=3000 \
    DATABASE_URL=file:/data/app.db \
    UPLOAD_DIR=/data/uploads \
    SEED_ON_START=true \
    CHECKPOINT_DISABLE=1
WORKDIR /app/backend
# node_modules is a pnpm symlink tree rooted in /app/node_modules: copy /app whole.
COPY --from=build --chown=node:node /app /app
# /data is the SQLite volume mount point; owned by the non-root user (a new named
# volume inherits this ownership on first use).
RUN mkdir -p /data && chown node:node /data
COPY --chown=node:node backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
USER node
EXPOSE 3000
# No curl in the image: use node's fetch. Healthy = GET / answers 2xx (the API process
# is serving; it does not exercise the database). Compose relies on this check.
HEALTHCHECK --interval=10s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["docker-entrypoint.sh"]
