# Built from the repository root (see docker-compose.yml: context ".").
# One image runs both the api (serves the web build too) and the worker.

ARG NODE_IMAGE=node:26.14.0-trixie-slim

# ── Web (Angular) ────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx ng build

# ── Backend (NestJS) ─────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS backend
WORKDIR /src/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE}
# ffmpeg: video posters and H.264 copies. libheif-examples: heif-dec for HEIC.
# perl: required by the ExifTool bundled with exiftool-vendored on Linux.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg libheif-examples perl tini ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    WEB_DIR=/app/web \
    THUMBS_DIR=/data/thumbs

WORKDIR /app
COPY --from=backend /src/backend/package.json ./package.json
COPY --from=backend /src/backend/node_modules ./node_modules
COPY --from=backend /src/backend/dist ./dist
COPY --from=web /src/web/dist/web/browser ./web

RUN mkdir -p /data/thumbs /data/geo /data/characters && chown -R node:node /data
USER node

EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["npm", "run", "start:api"]
