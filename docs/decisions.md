# Decisions

## Open (ask before assuming)

| Topic | Current default | Notes |
| --- | --- | --- |
| Library size | Unknown | Affects scan time and whether hashing large videos over the Docker bind mount is acceptable |
| Will the PC stay on? | Unknown | If not, the Android app relies on its cache while the server is off |
| One user or family? | Single user, many paired devices | No per-user accounts or permissions |
| Editor: copy or replace | Copy (`name_edit.jpg`) | `settings.editMode` only accepts `copy` for now |
| Feed: mixed or chronological | Mixed (60/25/15) | Switchable in Settings |
| Samsung tags | Standard fields only | Review a real Samsung photo with a tag and a location to confirm |

## Taken

- **UI language:** English (the initial brief mentioned Spanish UI, but the later instruction says all UI must be in English). Confirmed again for the phase 5 look, whose mockups were in Spanish.
- **Look (phase 5):** a dark "archive terminal" style from mockups inspired by an anime organization's interface. Only the feel is used (black, orange, cut corners, warning stripes, HUD labels): the mark is our own and no third-party logo, name or motto appears. Fonts are bundled, never loaded from the internet. Only data the server already has is shown; app lock, cloud backup and archived albums were left out. See [design.md](design.md).
- **API prefix:** all endpoints live under `/api` so the same port can serve the web app.
- **Authentication:** device tokens. A device pairs with `PAIRING_SECRET`; the browser gets an HttpOnly cookie (so `<img>`/`<video>` work), the Android app a Bearer token. Tokens are stored hashed in a `devices` collection (an addition to the five collections of the brief).
- **Place names:** ExifTool's offline geolocation database, resolved at scan time.
- **Map clustering:** server-side grid aggregation by zoom level.
- **Empty optional roots:** mounted from `./empty` (the brief called it `vacio/`; renamed to English).
- **Telemetry:** the NestJS scaffold's `@nestjs/observe` (external SaaS telemetry) was removed; nothing leaves the LAN.
- **Writes are previews by default:** organize endpoints only execute with an explicit `dryRun=false`.
- **Undo restores values, not bytes:** ExifTool rewrites the metadata block, so an undone file has a new hash; earlier operations are re-linked to it. Keeping byte-exact backups would double the disk use of every edited video.
- **Empty folders:** folders a move leaves empty are removed (never the root, inbox folders or the unsorted folder).
- **Auto-import:** per source, off by default; runs after each scan only with `MEDIA_MODE=rw` and only when no other operation is pending.

- **People and Google contacts:** contacts come from the Android phone (which syncs them with Google), not from the Google People API, so the server needs no Google Cloud project or stored Google token. A person without a contact is just a name.
- **Characters (anime, cartoons):** a third kind of tag next to topics and people, stored as `lr:hierarchicalSubject` `Characters|Name` plus the name in `dc:subject`. Unlike a person, a character can be the primary tag (folder), e.g. `Drawings/Evangelion/Asuka Langley`.
- **No video copies:** videos always play from the original, in the web too. Browser-compatible H.264 copies of HEVC videos were dropped: they used disk space and were hard to clean up.
- **AniList for characters:** the catalog can take names, series and pictures from AniList (no key). Only the typed text leaves the server; pictures are saved in `CHARACTERS_PATH`. The series stays in the catalog, not in the files (`Characters|Name` only).
- **Contact renamed in Google:** only flagged (`renamed`); the new name is written into the photos only when the user confirms the rename (preview + undo).
- **Delete moves to a trash folder:** `TRASH_FOLDER` (default `_Trash`) at the top of each root, so every delete can be undone like any other operation. Nothing erases files; the user empties the folder in Explorer.
