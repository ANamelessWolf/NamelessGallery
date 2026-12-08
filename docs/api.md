# API

Base path: `/api`. Every endpoint needs a device token — `Authorization: Bearer <token>` or the `ng_token` HttpOnly cookie — except `POST /auth/pair`, `POST /auth/logout` and `GET /health`.

Errors use Nest's body: `{ statusCode, message, error }`. Validation errors are `400` with `message` as a list.

## Auth and devices

| Method | Path | Body / query | Notes |
| --- | --- | --- | --- |
| POST | `/auth/pair` | `{ secret, name, cookie? }` | Returns `{ token, device }`. `cookie: true` also sets the HttpOnly cookie (web). Rate limited (5/min per IP) |
| GET | `/auth/me` | | Current device |
| POST | `/auth/devices` | `{ name }` | Creates a token for another device (QR for Android) |
| GET | `/auth/devices` | | Paired devices |
| DELETE | `/auth/devices/:id` | | Revoke |
| POST | `/auth/logout` | | Revokes the calling device and clears the cookie |

Android QR payload: `namelessgallery://pair?server=<url-encoded base URL>&token=<token>`.

## Browse

| Method | Path | Query | Notes |
| --- | --- | --- | --- |
| GET | `/feed` | `seed`, `cursor`, `limit` (≤100) | `{ mode, seed, items, nextCursor }`. Keep the returned `seed` for the session |
| GET | `/categories` | | Profiles: name, counts, cover, number of highlights |
| GET | `/categories/:name` | | Profile: summary, subcategories (highlights, `name: null` = "No subcategory"), top tags, people |
| GET | `/media` | `category`, `sub` (`__none__` = no subcategory), `tags` (csv, all), `person` (csv, all), `q`, `from`, `to` (ISO date or datetime; a plain `to` date includes the whole day), `type` (`image`/`video`), `favorite`, `root`, `inbox`, `folder` (files directly in this root-relative folder), `bbox` (`west,south,east,north`), `cursor`, `limit` (≤200) | Newest first. `{ items, nextCursor }` |
| GET | `/media/tags` | | All topic tags and people with counts |
| GET | `/media/:id` | | One item plus `duplicates` count and `windowsPath` (from `MEDIA_HOST_PATHS`; `null` when unknown) |
| GET | `/media/:id/thumb` | `size` (320, 640, 1600 — rounded up) | WebP. `404` while not generated (it is queued with priority) |
| GET | `/media/:id/file` | `variant` (`original`, `h264`) | Supports `Range`. `h264` is the browser-compatible copy of HEVC videos |
| GET | `/map` | `bbox`, `zoom` | Clusters `{ lat, lng, count, cover, placeName, bbox }` (phase 2) |

Media item (`MediaDto`): `id, type, root, path, name, category, subcategory, primaryTag, tags, people, description, favorite, rating, takenAt, takenAtOffset, location {lat,lng}, placeName, width, height, durationSec, sizeBytes, motionPhoto, inbox, tooDeep, thumbsReady, thumbs {small, medium, large}, fileUrl, playbackUrl, needsTranscode`.

URLs in DTOs are relative to the server and include a content-hash version, so clients can cache them forever.

## Library and settings

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/library/scan` | `{ force?, roots? }` | The "Sync" button. `202`; repeated clicks join the queued scan |
| GET | `/library/status` | | Counts, queue sizes, scan state, last scan report, `publicUrls` (from `PUBLIC_URLS`, defaults for the pairing QR) |
| GET | `/settings` | | `{ feedMode, feedWeights, editMode }` |
| PATCH | `/settings` | partial of the above | |
| GET | `/health` | | Public |

## Organize (phase 3)

Every write is a **preview unless `dryRun=false`** is sent. Previews work with `MEDIA_MODE=ro`; executing needs `rw` (403 otherwise). Details and rules: [operations.md](operations.md).

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| PATCH | `/media/bulk?dryRun=` | `{ ids, changes }` | Bulk edit. `200 { operationId, plan }` |
| GET | `/sources` | | Import origins (inbox folders and other roots) with `pending` counts |
| PATCH | `/sources/:id` | `{ destination?, autoImport?, enabled? }` | Destination is `Category` or `Category/Subcategory`; `null` = unsorted folder |
| POST | `/sources/:id/import?dryRun=` | `{ destination?, mediaIds?, addTags? }` | `200 { operationId, plan }` |
| GET | `/tags` | | `[{ key, name, kind, count, primaryCount }]` |
| PATCH | `/tags/:key?dryRun=` | `{ name?, kind? }` | Rename and/or mark as person/topic. `200 { operationId, plan, tag }` |
| GET | `/operations` | `?limit, before` | History, newest first, with step counts and `canUndo` |
| GET | `/operations/:id` | | Steps with status, moves and metadata before/after |
| POST | `/operations/:id/undo?dryRun=` | | Reverse plan; `200 { operationId, plan }` |
| POST | `/media/:id/edit?dryRun=` | `{ crop?: { x, y, width, height }, resize?: { percent } \| { longSide } \| { width } \| { height } }` | Photo editor. Crop values are fractions (0–1) of the displayed (oriented) photo. Creates `name_edit.jpg` next to the original. `200 { operationId, plan }` |

Plan: `{ kind, summary, writable, counts { total, moves, metadata, skipped }, warnings[], items[] }`; each item has `mediaId, name, from {root,path}, to {root,path} | null, metadata { before, after } | null, skipped, warnings[]`. `operationId` is `null` for previews and when nothing would change.
