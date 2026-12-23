# NamelessGallery

Self-hosted, SocialApp-style gallery to browse and organize the photos and videos of a Windows PC synced with OneDrive. A web app and an Android app (phone and tablet), with NestJS, MongoDB and Redis on Docker. LAN only (use Tailscale or similar for remote access).

The library itself is the source of truth: folders and standard metadata (XMP/IPTC/EXIF/QuickTime). MongoDB is an index that a scan can rebuild. Nothing leaves your network.

## Features

- **Albums:** every top-level folder is an album; its subfolders are highlights; a third-level folder named after a tag or character is a collection. Album cards show the cover, the number of files, the date range and the most frequent places.
- **Feed:** shuffled and weighted toward recent photos (or chronological), never repeating while you scroll. Filter by this week, month or year in any year, and pick which albums it shows. In the Android app, the video on screen plays muted in place.
- **Search:** free text with suggestions, photos / videos / favorites, people, characters, tags, dates and album, all combinable, with counters for the library and the results.
- **People and characters:** people are linked to the phone's Google contacts (synced through Android, no Google account on the server); anime and cartoon characters can take their name and picture from AniList.
- **Map:** photos grouped by area, place names resolved offline.
- **Organize:** imports from inbox folders and other roots, bulk edits (tags, people, characters, date, place, description, favorite), moves into subcategories and collections, quick classification from the feed, normalized file names. Every change has a preview and can be undone.
- **Delete:** files go to a trash folder in their root, so a delete can be undone too.
- **Copies and versions:** files with the same content and worse versions of the same photo (recompressed, resized, enhanced) are marked so you can keep the best one.
- **Editor:** crop and resize into a copy that keeps all the metadata.
- **Privacy:** files tagged `#NSFW` or `#Private` are hidden everywhere until you turn them on in Settings.
- **Android app:** everything above, including edits. Long operations keep running when you switch apps and end with a notification. Motion photos and videos play in the viewer.
- **Look:** a dark "archive terminal" style shared by both apps ([docs/design.md](docs/design.md)).

## Quick start

Requirements: Docker Desktop (WSL 2). Mark the media folders as **Always keep on this device** in OneDrive.

```bash
cp .env.example .env                         # then edit paths and PAIRING_SECRET
docker compose run --rm media-check          # verify the folders are readable
docker compose --profile app up -d --build   # api + worker + mongo + redis
```

Open `http://<pc-ip>:3000` (or the `API_PORT` you set), enter the pairing secret and press **Sync**.

Keep `MEDIA_MODE=ro` until you have tested the organize features on a copy of the library (see [docs/operations.md](docs/operations.md#testing-safely)). In read-only mode every change can still be previewed.

### Android app

```bash
npm run mobile:apk   # -> mobile/build/app/outputs/flutter-apk/app-release.apk
```

Install the APK, then open **Settings → Devices** in the web app, create a device and scan the QR code from the app's setup screen. The app keeps several addresses of the same server (for example LAN and Tailscale); switch between them in its Settings.

## Everyday commands

Run them from the repository root.

| Command | What it does |
| --- | --- |
| `npm run build` | Apply code changes: cached build, recreates only what changed (MongoDB and Redis untouched) |
| `npm run build:api` | Same, API and web only: the worker keeps scanning |
| `npm run scan` | Scan now (after moving folders in Explorer) and print the report; `scan:full` also re-reads every file's metadata |
| `npm run clean:build` | Rebuild from scratch without cache; keeps the index, thumbnails and history |

Maintenance tools for the library. Each one only prints a preview; the `:apply` variant writes:

| Command | What it does |
| --- | --- |
| `npm run normalize -- "<folder>"` | Rename a folder's files to `ddmmyyyy_Subcategory_Who_001.ext` |
| `npm run onedrive-dates -- "<folder>"` | Copy OneDrive's "Date taken" into files without a date (Windows) |
| `npm run google-json` | Copy dates, places, descriptions and people from a Google Takeout's `.json` files into its photos |
| `npm run similar -- "<folder>"` | Find the same photo saved twice and name the worse ones `<best>_v2.ext` (`similar:merge`, `similar:mark`) |
| `npm run copy-metadata -- "<original>" "<edited>"` | Give a photo edited in another app all the metadata of the original |

Details in [docs/operations.md](docs/operations.md).
<img width="899" height="1599" alt="imagen" src="https://github.com/user-attachments/assets/98b5d7b0-b793-4208-a9e1-946e92462168" />


## Development

See [CLAUDE.md](CLAUDE.md) for commands and rules, and [docs/](docs/) for details:

- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [Metadata mapping](docs/metadata.md)
- [Organizing: operations and undo](docs/operations.md)
- [Design: look of the web and Android apps](docs/design.md)
- [Decisions](docs/decisions.md)

| Part | Stack | Check |
| --- | --- | --- |
| `backend/` | NestJS (ESM), Vitest | `npm test && npm run build && npm run typecheck` |
| `web/` | Angular (standalone, signals, zoneless) | `npm run build && npm test` |
| `mobile/` | Flutter (Android) | `flutter analyze && flutter test` |

A synthetic sample library for development: `node backend/scripts/make-sample-library.mjs` (writes to `sample-library/`, git-ignored). Never run write tests on the real library.

## License

MIT. [Immich](https://immich.app) (AGPL) was used only as an architectural reference; no code was copied. The Barlow fonts are under the SIL Open Font License (`mobile/assets/fonts/OFL.txt`).
