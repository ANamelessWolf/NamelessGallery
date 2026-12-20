# Metadata mapping

Samsung Gallery keeps its tags in the app's own database (according to community reports, not yet confirmed with a real photo), so NamelessGallery reads and writes standard fields:

| Field | Photo (JPG / HEIC) | Video (MP4 / MOV) |
| --- | --- | --- |
| Tags | XMP `dc:subject`; in JPG also IPTC `Keywords` and `XPKeywords` | XMP `dc:subject` |
| Date | EXIF `DateTimeOriginal` + `OffsetTimeOriginal` | QuickTime `CreateDate` (UTC) |
| Location | EXIF GPS | QuickTime `GPSCoordinates` |
| Description | XMP `dc:description` | XMP `dc:description` |
| People | XMP `PersonInImage` and also `dc:subject` | same |
| Characters | XMP `lr:hierarchicalSubject` `Characters\|Name` and also `dc:subject` | same |
| Favorite | XMP `Rating` (favorite = rating ≥ 4; setting favorite writes 5) | same |

Reading:

- `tags` = `dc:subject` ∪ IPTC `Keywords` ∪ `XPKeywords` − `PersonInImage` − characters, de-duplicated case-insensitively; the folder's primary tag goes first. `XPKeywords` is read and written as UTF-16 (`exiftool-config.ts`); ExifTool's own UCS-2 cuts emoji to 16 bits, and such cut copies of an intact name are ignored.
- `characters` = last level of each `lr:hierarchicalSubject` entry under `Characters|` (Lightroom, digiKam and similar apps show them as a keyword tree). The plain `Characters` keyword those apps may add is dropped.
- A folder named after a character is the primary tag and stays in `characters` (people are never the primary tag).
- Date fallback: EXIF/QuickTime → file name (`20251102_141501`) → file mtime. `takenAtSource` records which one was used.
- Width/height are swapped for EXIF orientations 5–8 and video rotation 90/270.
- Motion photos (Samsung/Google) are detected from `MotionPhoto`, `MicroVideo` or the embedded video trailer. The viewers play the clip with their Motion button.

Writing (organize, see [operations.md](operations.md)):

- GPS is written as signed decimal values without `-n`; exiftool-vendored sets the N/S/E/W references.
- Every write keeps the original file's other metadata and never touches pixels.
- Damaged EXIF block (ExifTool: `Error reading … in IFD0`, `Bad GPS offset for …` and similar: a broken pointer or garbled directory some apps leave): EXIF can't be rewritten, so the write is retried with only the XMP and IPTC tags, which carry tags, people and characters. It is refused instead when that would lose something: a date or location change (they live in EXIF), or Windows keywords (`XPKeywords`) / an EXIF description that differ from what would be written, since the scan would read them back. Rebuilding the EXIF block is not attempted: it drops maker notes and other data.
- Missing JPEG end marker (ExifTool: `JPEG EOI marker not found`): Samsung panoramas go from the image data straight to Samsung's trailer. The two marker bytes (`FF D9`) are added before the trailer and the write is retried; pixels and Samsung's data stay the same, and the marker is taken out again if the retry fails. It is only done when that trailer is there and intact: a JPEG that was cut off is left alone and the step fails.
- Characters: `lr:hierarchicalSubject` is read from the file right before writing; entries outside `Characters|` (other apps' keyword trees) are kept.

Cropping / resizing (editor):

- `sharp` processes pixels, then ExifTool copies every tag from the original.
- Orientation is baked in (Orientation = 1) and `ExifImageWidth`/`ExifImageHeight` are updated; the embedded thumbnail is regenerated.
- Samsung Motion Photos: the copy is a still photo; the original keeps the video.
- HEIC: decoded with libheif first; the copy is a JPEG.
