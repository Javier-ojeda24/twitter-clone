# Frontend image. Build context MUST be the repo root (pnpm workspace + lockfile).

# ---- build stage: tsc -b && vite build -> /app/frontend/dist
FROM node:24-bookworm-slim AS build
RUN npm install -g pnpm@12.29.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN pnpm install --frozen-lockfile --filter frontend...
COPY frontend frontend
RUN pnpm --filter frontend build

# ---- serve stage: static files + /api proxy (see nginx.conf)
FROM nginx:alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
