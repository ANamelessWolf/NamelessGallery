# NamelessGallery backend

NestJS app with two entry points that share the same image:

| Entry | Script | Role |
| --- | --- | --- |
| `src/main.api.ts` | `npm run start:api` | HTTP API on port 3000 (prefix `/api`) and the web build |
| `src/main.worker.ts` | `npm run start:worker` | BullMQ processors: scans, thumbnails, transcoding, file operations |
| `src/cli.ts` | `npm run library:scan`, `thumbs:generate`, `thumbs:rebuild` | One-off maintenance in-process |

See the root `README.md` and `docs/` for architecture and the API.

## Local development

```bash
# MongoDB + Redis published on 127.0.0.1 only
docker compose -f ../docker-compose.yml -f ../docker-compose.dev.yml up -d mongo redis

# Synthetic sample library in ../sample-library (never use the real library for tests)
node scripts/make-sample-library.mjs

# .env.local (git-ignored), e.g.
#   MONGO_URL=mongodb://127.0.0.1:27017/nameless_gallery
#   REDIS_HOST=127.0.0.1
#   MEDIA_ROOTS=Main=../sample-library/Pictures,Secondary=../sample-library/Secondary,Videos=../sample-library/Videos
#   THUMBS_DIR=../data/thumbs
#   PAIRING_SECRET=<long random value>

npm run dev:api      # build + run the API with .env.local
npm run dev:worker   # build + run the worker with .env.local
npm test             # unit tests (Vitest)
```

Use npm 11 (`npx npm@11 install`) if npm 10 fails with `Cannot read properties of null (reading 'edgesOut')`.

Local runs need `ffmpeg` in PATH; HEIC thumbnails need `heif-dec` (libheif), which the Docker image includes.
