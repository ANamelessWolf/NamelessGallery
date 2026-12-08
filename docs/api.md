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
| GET | `/media` | `category`, `sub` (`__none__` = no subcategory), `tags` (csv, all), `person` (csv, all), `q`, `from`, `to` (ISO date or datetime; a plain `to` date includes the whole day), `type` (`image`/`video`), `favorite`, `root`, `inbox`, `bbox` (`west,south,east,north`), `cursor`, `limit` (≤200) | Newest first. `{ items, nextCursor }` |
| GET | `/media/tags` | | All topic tags and people with counts |
| GET | `/media/:id` | | One item plus `duplicates` count |
| GET | `/media/:id/thumb` | `size` (320, 640, 1600 — rounded up) | WebP. `404` while not generated (it is queued with priority) |
| GET | `/media/:id/file` | `variant` (`original`, `h264`) | Supports `Range`. `h264` is the browser-compatible copy of HEVC videos |
| GET | `/map` | `bbox`, `zoom` | Clusters `{ lat, lng, count, cover, placeName, bbox }` (phase 2) |

Media item (`MediaDto`): `id, type, root, path, name, category, subcategory, primaryTag, tags, people, description, favorite, rating, takenAt, takenAtOffset, location {lat,lng}, placeName, width, height, durationSec, sizeBytes, motionPhoto, inbox, tooDeep, thumbsReady, thumbs {small, medium, large}, fileUrl, playbackUrl, needsTranscode`.

URLs in DTOs are relative to the server and include a content-hash version, so clients can cache them forever.

## Library and settings

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/library/scan` | `{ force?, roots? }` | The "Sync" button. `202`; repeated clicks join the queued scan |
| GET | `/library/status` | | Counts, queue sizes, scan state, last scan report |
| GET | `/settings` | | `{ feedMode, feedWeights, editMode }` |
| PATCH | `/settings` | partial of the above | |
| GET | `/health` | | Public |

## Organize (phase 3, needs `MEDIA_MODE=rw` to execute; previews work read-only)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/sources` | Import origins (roots and inbox folders) with pending counts |
| PATCH | `/sources/:id` | `{ destination, autoImport, enabled }` |
| POST | `/sources/:id/import?dryRun=true` | `{ destination?, mediaIds? }` → plan. `dryRun=false` queues the operation |
| PATCH | `/media/bulk?dryRun=true` | `{ ids, changes }` → plan; see [operations.md](operations.md) |
| POST | `/media/:id/edit` | `{ crop?, resize?, dryRun? }` (phase 4) |
| GET | `/operations` | History |
| GET | `/operations/:id` | Steps and status |
| POST | `/operations/:id/undo` | Queues the reverse operation |
| GET/POST/PATCH | `/tags`, `/tags/:key` | Declare people, rename (phase 3) |
