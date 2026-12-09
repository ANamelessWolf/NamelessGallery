# NamelessGallery

Self-hosted, Instagram-style gallery to organize the photos and videos of a Windows PC synced with OneDrive. Flutter, Angular and NestJS on Docker. LAN only.

- **Profiles:** every top-level folder is an "account"; its subfolders are highlights; tags are filters.
- **Feed:** shuffled, weighted toward recent photos, never repeating while you scroll.
- **Search:** category, subcategory, tags, people, text and dates, combinable.
- **Map:** photos grouped by area, place names resolved offline.
- **Organize:** imports from sources, bulk edits, moves by primary tag; always with a preview and undo.
- **Editor:** crop and resize into a copy that keeps all metadata.

The library itself is the source of truth: folders and standard metadata (XMP/IPTC/EXIF/QuickTime). MongoDB is an index that can be rebuilt with a scan.

## Quick start

Requirements: Docker Desktop (WSL 2). Mark the media folders as **Always keep on this device** in OneDrive.

```bash
cp .env.example .env          # then edit paths and PAIRING_SECRET
docker compose run --rm media-check          # verify the folders are readable
docker compose --profile app up -d --build   # api + worker + mongo + redis
npm run build                                # apply code changes (cached build, recreates only what changed)
npm run build:api                            # API and web only; the worker is not restarted
npm run scan                                 # sync now after moving folders in Explorer; prints the scan report
npm run clean:build                          # rebuild from scratch (no cache); keeps the index, thumbnails and history
```

Open `http://<pc-ip>:3000` (or the `API_PORT` you set), enter the pairing secret, and press **Sync**. To pair the Android app, open **Settings → Devices** and scan the QR code from the app.

Keep `MEDIA_MODE=ro` until you have tested the organize features on a copy of the library (see [docs/operations.md](docs/operations.md#testing-safely)). In read-only mode every change can still be previewed.

## Development

See [CLAUDE.md](CLAUDE.md) for commands and rules, and [docs/](docs/) for details:

- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [Metadata mapping](docs/metadata.md)
- [Organizing: operations and undo](docs/operations.md)
- [Open decisions](docs/decisions.md)

A synthetic sample library for development: `cd backend && node scripts/make-sample-library.mjs` (writes to `sample-library/`, git-ignored).

## License

MIT. [Immich](https://immich.app) (AGPL) was used only as an architectural reference; no code was copied.
