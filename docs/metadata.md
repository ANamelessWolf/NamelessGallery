# Metadata mapping

Samsung Gallery keeps its tags in the app's own database (according to community reports, not yet confirmed with a real photo), so NamelessGallery reads and writes standard fields:

| Field | Photo (JPG / HEIC) | Video (MP4 / MOV) |
| --- | --- | --- |
| Tags | XMP `dc:subject`; in JPG also IPTC `Keywords` and `XPKeywords` | XMP `dc:subject` |
| Date | EXIF `DateTimeOriginal` + `OffsetTimeOriginal` | QuickTime `CreateDate` (UTC) |
| Location | EXIF GPS | QuickTime `GPSCoordinates` |
| Description | XMP `dc:description` | XMP `dc:description` |
| People | XMP `PersonInImage` and also `dc:subject` | same |
| Favorite | XMP `Rating` (favorite = rating ≥ 4; setting favorite writes 5) | same |

Reading:

- `tags` = `dc:subject` ∪ IPTC `Keywords` ∪ `XPKeywords` − `PersonInImage`, de-duplicated case-insensitively; the folder's primary tag goes first.
- Date fallback: EXIF/QuickTime → file name (`20251102_141501`) → file mtime. `takenAtSource` records which one was used.
- Width/height are swapped for EXIF orientations 5–8 and video rotation 90/270.
- Motion photos (Samsung/Google) are detected from `MotionPhoto`, `MicroVideo` or the embedded video trailer.

Writing (organize, see [operations.md](operations.md)):

- GPS is written as signed decimal values without `-n`; exiftool-vendored sets the N/S/E/W references.
- Every write keeps the original file's other metadata and never touches pixels.

Cropping / resizing (editor):

- `sharp` processes pixels, then ExifTool copies every tag from the original.
- Orientation is baked in (Orientation = 1) and `ExifImageWidth`/`ExifImageHeight` are updated; the embedded thumbnail is regenerated.
- Samsung Motion Photos: the copy is a still photo; the original keeps the video.
- HEIC: decoded with libheif first; the copy is a JPEG.
