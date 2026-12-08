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

- **UI language:** English (the initial brief mentioned Spanish UI, but the later instruction says all UI must be in English).
- **API prefix:** all endpoints live under `/api` so the same port can serve the web app.
- **Authentication:** device tokens. A device pairs with `PAIRING_SECRET`; the browser gets an HttpOnly cookie (so `<img>`/`<video>` work), the Android app a Bearer token. Tokens are stored hashed in a `devices` collection (an addition to the five collections of the brief).
- **Place names:** ExifTool's offline geolocation database, resolved at scan time.
- **Map clustering:** server-side grid aggregation by zoom level.
- **Empty optional roots:** mounted from `./empty` (the brief called it `vacio/`; renamed to English).
- **Telemetry:** the NestJS scaffold's `@nestjs/observe` (external SaaS telemetry) was removed; nothing leaves the LAN.
