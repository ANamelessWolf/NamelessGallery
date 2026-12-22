# Organizing: operations, previews and undo

Phase 3 adds every feature that writes to the library. They all follow the same pattern:

1. **Plan.** The API turns a request (bulk edit, import, tag change, undo) into a plan: for each file, where it moves and which metadata changes. Planning never touches files.
2. **Preview.** Every write endpoint is a preview unless the client sends `dryRun=false`. The web app always shows the plan first.
3. **Operation.** On confirmation the API plans again (never trusting the client's copy), stores the plan as an operation in `operations` and queues it.
4. **Run.** The worker runs operations one at a time (`operations` queue, concurrency 1). Each step is checked and applied separately.
5. **Undo.** Any finished operation can be undone; the undo is itself an operation with a preview.

Executing requires `MEDIA_MODE=rw`. With `ro`, previews work and execution answers 403.

## What a step does

For each file the worker:

1. Checks that the file still sits where the plan expected it and still has the content hash it was planned against. Otherwise the step fails with "File changed since the plan was made" (run Sync and preview again).
2. Writes the metadata with ExifTool (`-overwrite_original_in_place`, pixels untouched; see [metadata.md](metadata.md)). In place keeps the file's Windows creation date; a rename (move on the same volume) keeps it too. A move across volumes (copy + verify + delete) gets a new creation date: Linux, inside Docker, cannot set it.
3. Moves the file with `safeMove`: never overwrites (a taken name gets ` (n)`), and across volumes copies, verifies the SHA-256 and only then deletes the original.
4. Removes folders the move left empty (never the root, inbox folders or the unsorted folder; `rmdir` cannot delete files).
5. Re-reads the file into the index and reuses its thumbnails under the new hash.

A failing step does not stop the others. The operation ends as `done`, `partial` or `failed`; steps that were half applied (metadata written, move failed) are recorded so they can still be undone.

Writing in place rewrites the whole file: a large video can take minutes, so metadata writes have their own ExifTool process with a 30 min limit. Stopping the worker lets it finish the file it is writing (`stop_grace_period: 10m`) and fails the steps it had not started. If it is killed anyway, it marks the operation `partial` when it starts again: the step that was running says "Interrupted… Check the file", since that file may be half written. A leftover `<file>_exiftool_tmp` next to it is ExifTool's complete copy.

## Change request

`PATCH /api/media/bulk?dryRun=true` with `{ ids, changes }`. Every field is optional:

| Field | Effect |
| --- | --- |
| `addTags`, `removeTags` | Topic tags (`dc:subject`, and IPTC/XP keywords for JPEG) |
| `addPeople`, `removePeople` | People (`PersonInImage` + `dc:subject`) |
| `renameTag: { from, to }` | Renames a tag or person; renames its folder when it names a collection |
| `tagToPerson`, `personToTag` | Moves a name between topics and people |
| `primaryTag: string \| null` | The collection (third folder level, shown as "Collection" in the apps): a tag or character, added to the file when missing. `null` moves the file up to its subcategory |
| `placement: { category, subcategory }` | Moves the file. `category: null` = the unsorted folder |
| `description: string \| null` | `dc:description` |
| `favorite: boolean` | `Rating` 5, or 0 when unmarking a rating ≥ 4 |
| `takenAt: { local, offset }` | Capture time as local wall time + UTC offset |
| `shiftMinutes` | Shifts the capture time (wrong camera clock), keeps the offset |
| `location: { lat, lng } \| null` | GPS (photos) / `GPSCoordinates` (videos) |

Library rules applied by the planner:

- A person is never a collection; asking for it is ignored with a warning.
- A collection needs a category and a subcategory (three-level rule).
- Removing the collection's tag from a file's tags moves it up one level.
- Adding a tag never moves a file into a collection.
- A `placement` to another subcategory takes the file out of its collection (it keeps the tag) unless `primaryTag` names one there. A `placement` to the same subcategory keeps it.
- Folders deeper than three levels are never flattened unless the request moves those files explicitly.
- Formats ExifTool cannot write (AVI, MKV, WebM) can still be moved; their metadata changes are skipped with a warning.

## File names

A file that **moves** (bulk edit with `placement` or `primaryTag`, import) gets a normalized name. Edits that leave a file in its folder keep its name, and so do delete, undo and the photo editor.

```
ddmmyyyy[_Subcategory][_Who]_nnn.ext      e.g. 14112023_FullMetalAlchemist_EdwardElric_001.jpg
```

- `ddmmyyyy`: capture date in the photo's own time zone (`takenAtOffset`, else the server's `TZ`), after the edit is applied.
- `Subcategory`: the second folder level of the destination; omitted when there is none.
- `Who`: the first person, else the first character; omitted when there is neither.
- Parts keep only letters and digits: accents are removed (`París` → `Paris`), spaces and symbols dropped (`Full Metal Alchemist` → `FullMetalAlchemist`).
- `nnn`: always three digits, the first free index for that name and extension in the destination folder (on disk and in the same plan). A photo and a video can share an index (`_001.jpg`, `_001.mp4`), which keeps Live Photo pairs together.
- The extension keeps its original case, unless it does not match the content: an image saved with the wrong extension (a JPEG named `.png`, recognized by its first bytes) gets the real one (`.jpg`), and moves before its metadata is written, because ExifTool refuses to write a file whose extension lies. Such a file can't have its metadata edited in place: the edit asks to move it or to rename it in Explorer.

The code is `backend/src/organize/file-naming.ts`.

### Normalizing an existing folder

```bash
npm run normalize -- "C:\Users\me\OneDrive\Imágenes\Anime\Full Metal Alchemist"            # preview
npm run normalize:apply -- "C:\Users\me\OneDrive\Imágenes\Anime\Full Metal Alchemist"    # rename
npm run normalize:apply -- "Anime/Full Metal Alchemist"                                   # root-relative path, --root Main by default
```

It runs `node dist/cli.js normalize <folder> [--apply] [--root <name>]` in the worker container. The folder is a Windows path under one of `MEDIA_HOST_PATHS` or a path relative to a root; subfolders are included. Files are renamed in place, oldest first; files that already follow the pattern are skipped, so running it again does nothing. With `--apply` it is a normal `rename` operation: it needs `MEDIA_MODE=rw`, it shows in Organize → History and can be undone there. Only the name changes, so the Windows creation date and the content are kept. Run `npm run scan` first if files were added in Explorer, since only indexed files are renamed.

The `:apply` scripts exist because flags like `--apply` do not survive npm from PowerShell: PowerShell drops the `--` separator, and npm then keeps the flag for itself and ignores it.

## Files without a capture date

Downloaded images (Pinterest, Tumblr…) often have no date inside. The scanner then uses the modification time (`takenAtSource: 'mtime'`), which every metadata write resets to now. So when a write goes to such a file, the planner also writes its current date into `DateTimeOriginal` (the preview shows it as a date change). From then on the date belongs to the file.

OneDrive keeps its own "Date taken" for these photos in the cloud. Explorer shows it, but it is not in the file, so the server (Linux, in Docker) cannot read it. To copy it into the files:

```bash
npm run onedrive-dates -- "C:\Users\me\OneDrive\Imágenes\Anime"            # preview
npm run onedrive-dates:apply -- "C:\Users\me\OneDrive\Imágenes\Anime"    # write the dates
npm run onedrive-dates -- "C:\...\a.jpg" "C:\...\b.jpg"                     # single files (folders and files can be mixed)
```

OneDrive recomputes its date when a file is uploaded again, so a file that lost its date before this fix may also show a wrong one in OneDrive (often the moment of the edit). Check the preview before applying, and prefer single files over whole folders: on a folder every file whose date comes from the modification time gets written, and OneDrive uploads each one again.

Windows only. `scripts/onedrive-dates.ps1` reads the date Windows reports for each photo of the folder and its subfolders (read-only; files outside OneDrive without a date give none). The worker's `set-dates` command then writes it only into files whose date comes from the modification time; files with a date of their own are skipped. With `--apply` it is one undoable operation. Run it before `npm run normalize` so the names get the real date.

## Google Photos exports (Takeout)

Google Takeout leaves what Google knows about each photo in a `.json` file next to it. `google-json` copies it into the photos of the export, also after they were imported (the import operations record where each file came from). The `.json` files must still be in the export folder.

```bash
npm run google-json                              # preview; the export is in the Secondary root
npm run google-json -- --verbose                 # also list every file and its changes
npm run google-json -- --person "Jenny=Jennifer Doe"   # Google's name = the library's name (nothing after "=" leaves the person out)
npm run google-json:apply                        # write, with the same options, as one undoable operation
```

- Only what a file lacks is written: the date if it comes from the modification time, the location, the description, missing people and the favorite mark.
- Google's dates are UTC; they are converted to the local time of `TZ`.
- People get the name they have in the library or in the contacts when a single one fits; otherwise Google's name.
- Identical files of the export (album and year folders) get the same data. A file that is also a copy of one outside the export is left alone, since writing would stop it from being found as a copy.
- Names are not changed: run `npm run normalize` afterwards so they get the recovered date.

## Similar photos

The same picture is often saved twice: the original and the one Google Photos or WhatsApp recompressed. `similar` finds them and names the worse ones after the best, so they sit together and you decide which to delete. It deletes nothing.

```bash
npm run similar -- "C:\Users\me\OneDrive\Imágenes\Camera\Convoy"          # preview
npm run similar:apply -- "C:\Users\me\OneDrive\Imágenes\Camera\Convoy"    # rename: a_002.jpg -> a_001_v2.jpg
npm run similar:merge -- "C:\Users\me\OneDrive\Imágenes\Camera\Convoy"    # rename, and copy to the best what only the others have
npm run similar:mark -- "C:\Users\me\OneDrive\Imágenes\Camera\Convoy"     # only the badge in the app: no file is touched
```

- The best is the one with the most pixels, then the biggest file. The others become `<best>_v2`, `_v3`…
- It finds recompressed and resized copies, and versions with other light or color (Google's "-edited" photos) when both were taken at the same second. The preview marks the latter; there the bigger file may be the edited one.
- Cropped or rotated versions, bursts, videos and RAW files are left out. Each folder is compared on its own (subfolders included).
- The preview says when the best one lacks people, characters, tags, a description, a location, a date or the favorite mark that another version has. `similar:merge` writes them into the best one (what it already says is kept), so the others can be deleted without losing anything.
- The last three commands mark the worse versions (`similarTo` in the database, kept when files move): the app and the web show a **Similar** badge (and **Best** on the one to keep), a Similar filter in albums and the list of versions in the photo's information. With that filter "Select all" leaves the best ones out. The mark goes away when the best one is deleted.
- Thumbnails are compared, so run `npm run scan` first if files were added. With `:apply` or `:merge` it is one undoable operation; running it again changes nothing, and `normalize` keeps the `_v2` names.

## Metadata of an edited photo

A photo sharpened or enhanced in another app usually loses its information, so it shows up as new. `copy-metadata` gives it all the metadata of the original:

```bash
npm run copy-metadata -- "C:\...\a.jpg" "C:\...\a_sharpened.jpg"          # preview: the original first, then the edited one
npm run copy-metadata:apply -- "C:\...\a.jpg" "C:\...\a_sharpened.jpg"    # write
```

- The edited photo's EXIF, XMP and IPTC are replaced with the original's: date, camera, location, people, characters, tags, description, rating. It also gets the original's modification date; Windows' creation date is the moment of the copy.
- What describes the edited picture stays: pixels (checked after writing), size, orientation, color profile and content credentials (C2PA, "made with AI"). The embedded thumbnail is made again; motion photo tags are dropped.
- The original is never modified. A copy of the untouched edited file is kept in `_Trash`, and undoing the operation puts it back exactly as it was.

## Sources and import

Sources come from the configuration: each inbox folder of the library root (`INBOX_FOLDERS`, e.g. `Camera Roll`) and each other root (e.g. `Videos`, `Secondary`). Per source the user sets:

- **Destination**: `Category` or `Category/Subcategory`. Empty means the unsorted folder (`UNSORTED_FOLDER`, default `_Por clasificar`).
- **Auto-import**: after each scan, with `MEDIA_MODE=rw`, files in the source are imported without a preview. Skipped while another operation is pending.

`POST /api/sources/:id/import?dryRun=true` with `{ destination?, mediaIds?, addTags? }`.

## Tags

`PATCH /api/tags/:key?dryRun=true` with `{ name?, kind? }` plans the rewrite of every file that carries the tag. Marking a topic as a person moves its folder files up one level (the scan report lists such "person folders"; the Organize → Issues page fixes them).

## Photo editor

`POST /api/media/:id/edit?dryRun=true` with `{ crop?, resize? }` crops and/or resizes a photo into a **new** JPEG next to it (`name_edit.jpg`, or `name_edit (2).jpg`…); the original is never modified (`settings.editMode` is `copy`).

- Crop values are fractions of the displayed photo (after EXIF orientation). The web editor offers free, 1:1, 4:3, 3:2, 16:9, 5:3, 5:4 and 7:5, in landscape or portrait; the Android app free, 1:1, 4:3, 3:2, 16:9 and 5:4.
- Resize by percent, long side, width or height (the other side keeps the aspect ratio); photos are never enlarged.
- `sharp` processes the pixels (orientation baked in, JPEG quality 92, 4:4:4, ICC profile kept), then ExifTool copies every tag from the original and sets `Orientation = 1`, the EXIF dimensions and a new embedded thumbnail.
- Motion photos: the copy is a still photo (motion photo tags are dropped); the original keeps its video.
- HEIC is decoded with libheif; the copy is a JPEG.
- DNG is edited from its embedded JPEG preview; the copy is a JPEG.
- Undoing an edit deletes the copy, and only while it is unchanged (same hash).

## Delete

Nothing is erased. Delete moves each file to the trash folder (`TRASH_FOLDER`, default `_Trash`) at the top of its own root, keeping its path, e.g. `Main/Camera/Trips/a.jpg` → `Main/_Trash/Camera/Trips/a.jpg`.

- The scanner never enters the trash folder and it is never a category; trashed files stay in the index as hidden (`missing`), with their thumbnails, so undo is instant.
- Undo (Organize → History) moves the file back. Moving it out of the trash in Explorer also works: the next scan finds it by hash.
- Emptying the trash is manual, in Explorer (files then go to the Windows / OneDrive recycle bin).

## Undo

`POST /api/operations/:id/undo?dryRun=true` builds the reverse plan from the steps that were applied: files move back (with a ` (n)` suffix if the old name was taken meanwhile) and metadata is written back to its previous values.

- Undo restores the values, not the exact bytes: ExifTool rewrites the metadata block, so the file's hash changes. Earlier operations are re-linked to the new hash so they can still be undone in reverse order.
- A file changed after the operation (by a later operation or outside NamelessGallery) is skipped; undo the later operation first.
- An undo cannot be undone; make the change again instead.
- Undoing a tag rename or a person/topic change also restores the tag record.

## Testing safely

Never test writes on the real library. Copy the synthetic sample library and point a separate stack at the copy:

```bash
node backend/scripts/make-sample-library.mjs
cp -r sample-library data/rw-library        # data/ is git-ignored
# .env for the test stack: MEDIA_MODE=rw, MEDIA_ROOTS pointing at data/rw-library, a separate MONGO_URL database
```
