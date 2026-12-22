# CLAUDE.md

Self-hosted, Instagram-style gallery for the photos and videos of a Windows PC synced with OneDrive. LAN only (remote access via Tailscale, handled by the user).

## Language

- Code, identifiers, comments, UI text and documentation: **English**.
- Conversation with the user: Spanish.
- User data (folder names like `_Por clasificar`, tags, categories) is kept as-is.

## Layout

| Folder | Content |
| --- | --- |
| `backend/` | NestJS 12 (ESM, Vitest). Entries: `src/main.api.ts`, `src/main.worker.ts`, `src/cli.ts` |
| `web/` | Angular 22 (standalone, signals, zoneless). Served by the API on the same port |
| `mobile/` | Flutter app (Android phone and tablet) |
| `docs/` | Architecture, API, metadata mapping, operations |
| `scripts/` | `media-check.mjs` (read-only diagnostics of mounted folders) |

Root: `docker-compose.yml` (+ `docker-compose.dev.yml`), `.env.example`, `backend/Dockerfile` (built with context `.`).

## Safety rules (the library is irreplaceable)

- Develop and test against the synthetic sample library (`node backend/scripts/make-sample-library.mjs` → `sample-library/`). Never run write tests on the real library.
- `MEDIA_MODE=ro` mounts media read-only. Every write path must call `LibraryService.assertWritable()`.
- Never overwrite: free names get a ` (n)` suffix (`common/safe-fs.ts`).
- A file that moves gets a normalized name, `ddmmyyyy[_Subcategory][_Who]_001.ext` (`organize/file-naming.ts`); files that stay keep their name.
- Moves across volumes: copy, verify SHA-256, then delete (`safeMove`).
- Every write operation has a `dryRun` preview and is recorded in `operations` so it can be undone.
- Scanning never modifies files (writing metadata makes OneDrive re-upload them).
- Never commit `.env`, photos, thumbnails, `sample-library/`, `data/`.

## Library rules

- `<category>/<subcategory>/<collection>/<file>`, max three folder levels; deeper is reported, never flattened.
- A collection (UI name; `primaryTag` in code and API) is a third-level folder named after a tag or character. The folder gives it (not the order of `dc:subject`). A person is never a collection.
- Moving a file into a collection adds the tag if missing; adding a tag never moves a file; moving a file to another subcategory takes it out of its collection (the tag stays).
- `tags` = `dc:subject` (+ IPTC Keywords / XPKeywords) minus `PersonInImage` and characters.
- Characters = `lr:hierarchicalSubject` entries `Characters|Name`; unlike people, a character can be a collection.
- Files are identified by content hash, so moves made in Explorer are detected.
- Inbox folders (`INBOX_FOLDERS`, e.g. Camera Roll) and `UNSORTED_FOLDER` are not categories (its files have none), but the unsorted folder is listed as an album.

## Commands

```bash
# backend (Node >= 22.12; use `npx npm@11 install` if npm 10 fails with "edgesOut")
cd backend && npm test && npm run build && npm run typecheck
# web (Angular CLI 22 needs Node >= 22.22; without it: npx -y -p node@24 -c "node node_modules/@angular/cli/bin/ng.js build")
cd web && npm run build && npm test
# mobile
cd mobile && flutter analyze && flutter test
npm run mobile:apk   # from the root: release APK -> mobile/build/app/outputs/flutter-apk/app-release.apk
# full stack
docker compose --profile app up -d --build
npm run build        # from the root: rebuild with cache, recreate only what changed (mongo/redis untouched)
npm run build:api    # same, API + web only: the worker keeps scanning
npm run scan         # from the root: queue a scan in the worker and wait for its report (scan:full re-reads metadata)
npm run normalize -- "<folder>"   # from the root (normalize:apply to run it): rename a folder's files to ddmmyyyy_Sub_Who_001.ext
npm run onedrive-dates -- "<folder>"   # from the root, Windows (onedrive-dates:apply to write): copy OneDrive's "Date taken" into files without a date
npm run google-json   # from the root (google-json:apply to write): copy dates, places, descriptions and people from a Google Takeout's .json files into its photos
npm run similar -- "<folder>"   # from the root (similar:apply to rename, similar:merge to also copy their data to the best, similar:mark for the app's badge only): find the same photo saved twice (recompressed, resized, enhanced) and name the worse ones <best>_v2.ext
npm run copy-metadata -- "<original>" "<edited>"   # from the root (copy-metadata:apply to write): give a photo edited in another app all the metadata of the original
npm run clean:build   # from the root: down, rebuild images without cache, recreate containers (volumes are kept)
```

## Conventions

- Backend: relative imports end in `.js`; validation with Zod via `@Body({ schema })` / `@Query({ schema })`; never `import type` an injected class; POST actions use `@HttpCode(200)`.
- API routes live under `/api`. Every route needs a device token (Bearer header or `ng_token` cookie) except `POST /api/auth/pair`, `/api/auth/logout` and `/api/health`.
- Web: signals + `OnPush`; effects that write signals must use `untracked` for state they also read.
- Branches per phase/feature; commits are fine, never open PRs (the user reviews and pushes).
- Decisions still open are listed in `docs/decisions.md`; ask before assuming.
