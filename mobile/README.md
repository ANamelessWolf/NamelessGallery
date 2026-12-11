# NamelessGallery — Android client

Flutter app for phones and tablets. It talks to the NamelessGallery API on the local network (or over Tailscale).

## Features

- Feed, category profiles (grid or feed view, toggle in the app bar), combinable search (text, category, tags, people, characters, dates, type, favorites). Tapping Home again scrolls the feed to the top.
- **Quick classification** on feed posts, applied without a preview (undoable in the web's History): star = favorite; at a category root, chips move the photo to a subcategory; inside a subcategory, primary-tag chips move it to that folder, people, character and secondary-tag chips only write metadata. Chips come from what the subcategory already uses; add new ones through Edit.
- Full-screen viewer (photos fitted to the screen on a background of their own edge color) with pinch and double-tap zoom (the original file replaces the 1600 px preview past 1.5x for JPEG/PNG/WebP), quick vertical swipes to close or open the info, video playback (the original file; Android plays HEVC) and an info sheet (with the file's Windows path, copyable).
- **Edit details** (pencil icon in the viewer): add / remove tags, change category and subcategory (moves the file). Shows the server's preview before applying.
- **Crop / resize** (crop icon, photos only): aspect presets, drag the corners, resize by width, height, long side or percent keeping the ratio. Saves a new `name_edit.jpg`; the original is never changed.
- **People** (Settings → People): catalog of people linked to the phone contacts (synced with Google). Sync reads the contacts (permission asked once), links people with the same name, uploads photos of linked contacts, and flags contacts renamed in Google so you can rename them in the photos (preview + undo). In Edit details, "Add person" picks from the catalog, the contacts, or a plain name.
- **Characters** (anime, cartoons): like people, but not linked to contacts and allowed as a folder (primary tag). In Edit details, "Add character" picks from the catalog (with pictures), searches AniList while you type (the server saves the picked character's name, series and picture), or creates one by name.
- **Delete** (trash icon in the viewer): moves the file to the library's `_Trash` folder after a confirmation; undo it in the web app.
- Writes need `MEDIA_MODE=rw` on the server; in read-only mode the preview still works. Undo is in the web app (Organize → History).
- Map with server-side clusters (`GET /api/map`), tap a cluster to see its photos.
- Responsive layout: bottom navigation on phones, navigation rail at ≥ 840 dp (tablet landscape).

## Pairing

On first run the app asks for a server:

- **QR code**: in the web app open Settings → Devices → Create device and show QR, then scan it.
- **Manual**: enter the server address (e.g. `192.168.1.10:3000`) and the `PAIRING_SECRET`.

Settings → Server lists the addresses of the server (e.g. local network and Tailscale): tap one to switch, or add, edit and remove them. They are ways to reach the same server, so they share the device token; the app checks an address before switching to it.

The device token is stored with `flutter_secure_storage`. Plain HTTP is accepted only for private, link-local, Tailscale (`100.64.0.0/10`, `*.ts.net`) and `.local` addresses; anything else must be HTTPS.

From the Android emulator the host machine is `10.0.2.2` (e.g. `10.0.2.2:3080`).

## Development

```bash
flutter pub get
flutter analyze
flutter test
flutter run            # or: flutter build apk --debug
```

Release APK from the repository root: `npm run mobile:apk` (output: `mobile/build/app/outputs/flutter-apk/app-release.apk`). It is signed with the debug key until a release keystore is configured.

`android/gradle.properties` sets `kotlin.incremental=false` because the project lives on a different drive than the Pub cache, which breaks Kotlin's incremental cache on Windows.
