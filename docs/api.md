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
| GET | `/feed` | `seed`, `cursor`, `limit` (≤100), `period` (`week`, `month`, `year`) | `{ mode, period, seed, items, nextCursor }`. Keep the returned `seed` for the session. `week` = the days of the current week (Mon–Sun) in any year, `month` = the current month in any year, `year` = the current year; judged by each photo's local capture date (`TZ` when it has no offset). Use a new seed when the period changes |
| GET | `/categories` | | Profiles: name, counts, cover, number of highlights, date range (`earliestAt`, `latestAt`) and up to three `places` (most frequent first). The unsorted folder (`UNSORTED_FOLDER`) comes first while it has files; its name works as a category in the routes below, `/media` and `/map` |
| GET | `/categories/:name` | | Profile: summary, subcategories (highlights, most media first; `name: null` = "No subcategory"), top tags, people, characters |
| GET | `/categories/:name/filters?sub=` | | Name filters of one highlight: `tags`, `people` and `characters` used in subcategory `sub` (`__none__` = files directly in the category), each `{ name, count }`, most used first, up to 50 each |
| GET | `/categories/:name/suggestions?sub=` | | Quick-classification shortcuts for feed posts, each `{ name, count }` sorted by count. Without `sub` (photo at the category root): `subcategories` only. With `sub`: `primaryTags` (collections: third-level folders, characters included), `people`, `characters` and secondary `tags` used in that subcategory. Up to 15 each |
| GET | `/media` | `category`, `sub` (`__none__` = no subcategory), `tags` (name list, all; `tagMatch=any` for any of them), `person` (name list, all), `character` (name list, all) — a name list is comma-separated, or `;`-separated with a trailing `;` when a name has a comma (`Alanis Montes, Sama;`); names never contain `;`, `q`, `from`, `to` (ISO date or datetime; a plain `to` date includes the whole day), `type` (`image`/`video`), `favorite`, `untagged` (`true`: no people, characters or tags besides the primary tag), `unknown` (`true`: no people and no characters; tags may be there), `duplicates` (`true`: only copies of another file with the same content; the original is left out), `similar` (`true`: only worse versions of another photo; the best is left out), `withOriginals` (`true`, with `duplicates` or `similar`: the original / best files too), `root`, `inbox`, `folder` (files directly in this root-relative folder), `bbox` (`west,south,east,north`), `cursor`, `limit` (≤200) | Newest first. `{ items, nextCursor }`. Each item has `duplicate: true` when it is a copy: in a group of files with the same hash, the original is the one with a normalized name, else one not named like a Windows copy (` - Copy`, ` - copia`, ` (2)`), else the oldest (mtime), else the first path. `similar: true` marks a worse version of another photo (recompressed, resized, other light), found by `npm run similar:*` (see operations.md). `hasCopies` / `hasSimilar: true` mark the original and the best version of those groups |
| GET | `/media/stats` | Same filters as `/media` | Counters of the search page: `{ images, videos, favoriteImages, favoriteVideos }` of the files that match the filters, with `type` and `favorite` left out so each kind chip has its count (`duplicates` / `similar` are ignored), and `{ albums, people, places }` of the whole library (albums as in `/categories`, people with at least one file, distinct place names). Hidden files (#NSFW, #Private) are not counted |
| GET | `/media/tags` | | `{ topics, people, characters }` with counts (catalog people and characters also with 0) |
| GET | `/media/:id` | | One item plus `duplicate` (see `/media`), `duplicates` count and `windowsPath` (from `MEDIA_HOST_PATHS`; `null` when unknown) |
| GET | `/media/:id/copies` | | Other files with the same content: `{ items }`, each a media item plus `original` (the file the others are copies of; see `/media`). Original first, then by path. Files of hidden tags are left out |
| GET | `/media/:id/similar` | | Other versions of the same picture: `{ items }`, each a media item plus `original` (the best one). Best first, then by path. Files of hidden tags are left out; empty when the best one was deleted |
| GET | `/media/:id/exif` | | Every metadata tag ExifTool reads from the file (EXIF, XMP, IPTC, maker notes, file info): `{ items: [{ name, value }] }` in ExifTool's order, values as text (long ones cut at 500 characters). Read only |
| GET | `/media/:id/thumb` | `size` (320, 640, 1600 — rounded up) | WebP. `404` while not generated (it is queued with priority) |
| GET | `/media/:id/file` | | Original file. Supports `Range`. No converted copies are made (HEVC plays only where the browser or the phone supports it) |
| GET | `/media/:id/motion` | | The short video inside a motion photo (MP4, H.264 or HEVC as the phone recorded it). Supports `Range`. `404` when the photo has none. It is copied to a temporary folder of the API; the photo is only read |
| GET | `/map` | `bbox`, `zoom` | Clusters `{ lat, lng, count, cover, placeName, bbox }` (phase 2) |

Media item (`MediaDto`): `id, type, root, path, name, category, subcategory, primaryTag, tags, people, characters, description, favorite, rating, takenAt, takenAtOffset, location {lat,lng}, placeName, width, height, durationSec, sizeBytes, motionPhoto, inbox, tooDeep, thumbsReady, thumbs {small, medium, large}, fileUrl, motionUrl` (motion photos only, else `null`)`, playbackUrl` (= `fileUrl` for videos), `needsTranscode` (HEVC or another codec some browsers cannot play).

URLs in DTOs are relative to the server and include a content-hash version, so clients can cache them forever.

## Library and settings

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| POST | `/library/scan` | `{ force?, roots? }` | The "Sync" button. `202`; repeated clicks join the queued scan |
| GET | `/library/status` | | Counts, queue sizes, scan state, last scan report, `publicUrls` (from `PUBLIC_URLS`, defaults for the pairing QR) |
| GET | `/settings` | | `{ feedMode, feedWeights, editMode, showNsfw, showPrivate, feedHiddenAlbums }`. `feedHiddenAlbums` (default `[]`): albums (category names, or the unsorted folder) left out of `/feed`; albums not listed, new ones included, are in it. `showNsfw` / `showPrivate` (default `false`): files tagged `NSFW` / `Private` (any case) are left out of `/media`, the feed, the map, profiles, highlights, people, characters and `/media/tags` unless their switch is on; a file with both tags needs both. Organize, stats and `/media/:id` are not filtered |
| PATCH | `/settings` | partial of the above | |
| GET | `/health` | | Public |

## Organize (phase 3)

Every write is a **preview unless `dryRun=false`** is sent. Previews work with `MEDIA_MODE=ro`; executing needs `rw` (403 otherwise). Details and rules: [operations.md](operations.md).

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| PATCH | `/media/bulk?dryRun=` | `{ ids, changes }` | Bulk edit. `changes`: `addTags`, `removeTags`, `addPeople`, `removePeople`, `addCharacters`, `removeCharacters`, `renameTag`, `tagToPerson` / `personToTag`, `tagToCharacter` / `characterToTag`, `primaryTag`, `placement`, `description`, `favorite`, `takenAt`, `shiftMinutes`, `location`. `200 { operationId, plan }` |
| GET | `/sources` | | Import origins (inbox folders and other roots) with `pending` counts |
| PATCH | `/sources/:id` | `{ destination?, autoImport?, enabled? }` | Destination is `Category` or `Category/Subcategory`; `null` = unsorted folder |
| POST | `/sources/:id/import?dryRun=` | `{ destination?, mediaIds?, addTags? }` | `200 { operationId, plan }` |
| GET | `/tags` | | `[{ key, name, kind, count, primaryCount }]` |
| PATCH | `/tags/:key?dryRun=` | `{ name?, kind? }` (`topic` / `person` / `character`) | Rename and/or change its kind. `200 { operationId, plan, tag }` |
| GET | `/operations` | `?limit, before` | History, newest first, with step counts and `canUndo` |
| GET | `/operations/:id` | | Steps with status, moves and metadata before/after |
| POST | `/operations/:id/undo?dryRun=` | | Reverse plan; `200 { operationId, plan }` |
| POST | `/media/delete?dryRun=` | `{ ids }` | Delete = move to `TRASH_FOLDER` at the top of the file's root, keeping its path (`_Trash/Trips/a.jpg`). The file is hidden everywhere; undo moves it back. `200 { operationId, plan }` |
| POST | `/media/:id/edit?dryRun=` | `{ crop?: { x, y, width, height }, resize?: { percent } \| { longSide } \| { width } \| { height } }` | Photo editor. Crop values are fractions (0–1) of the displayed (oriented) photo. Creates `name_edit.jpg` next to the original. `200 { operationId, plan }` |

Plan: `{ kind, summary, writable, counts { total, moves, metadata, skipped }, warnings[], items[] }`; each item has `mediaId, name, from {root,path}, to {root,path} | null, metadata { before, after } | null, skipped, warnings[]`. `operationId` is `null` for previews and when nothing would change.

## Characters

Characters are tags of kind `character` (`lr:hierarchicalSubject` `Characters|Name`). The catalog can be filled from [AniList](https://anilist.co) (public GraphQL API, no key): the server sends AniList only the typed text or a character id, caches searches for a day, and keeps the picture of each picked character in `CHARACTERS_PATH`. Nothing about the library is sent.

| Method | Path | Body / query | Description |
| --- | --- | --- | --- |
| GET | `/characters` | | Catalog, most used first: `{ key, name, count, anilistId, nativeName, series, imageUrl }` |
| GET | `/characters/lookup?q=` | `q` (2–100 chars) | AniList search: `{ id, name, nativeName, alternative, imageUrl (AniList CDN), series, favourites, inCatalog }`. `502` when AniList is unreachable or rate-limited |
| POST | `/characters` | `{ name?, anilistId? }` | Adds a character to the catalog (no file changes). With `anilistId` the name, series and picture come from AniList; an entry already linked to that id is returned. `409` if the name is a topic or a person |
| GET | `/characters/:key/image` | | Saved picture |

## People

People are person tags (`PersonInImage`). Each one can be linked to a phone contact: the Android app sends the phone's contacts, which Android keeps in sync with Google. Only the index changes here; renaming a person in the photos is `PATCH /tags/:key` (preview, operation, undo).

| Method | Path | Body / query | Notes |
| --- | --- | --- | --- |
| GET | `/people` | | Every person, also with 0 photos: `{ key, name, count, contact { id, name, avatarHash } \| null, contactMissing, renamed }`. `renamed` = the contact now has another name |
| POST | `/people` | `{ name, contactId? }` | Adds a person to the catalog (no file changes). `409` if the name is a topic tag |
| PATCH | `/people/:key` | `{ contactId \| null }` | Links / unlinks a contact. `409` if the contact is linked to someone else |
| GET | `/contacts` | | `{ id, name, avatarHash, personKey }` |
| PUT | `/contacts` | `{ contacts: [{ id, name }] }` | Replaces the list (missing ones are removed), then links people without a contact to the only contact with exactly the same name. `{ contacts, linked }` |
| PUT | `/contacts/:id/avatar` | `{ data: base64 JPEG ≤ 256 KB }` | Photo of a linked contact. `{ avatarHash }` |
| GET | `/contacts/:id/avatar` | `?v=avatarHash` | JPEG |
