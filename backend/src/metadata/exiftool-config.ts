import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DefaultExiftoolArgs } from 'exiftool-vendored';

/**
 * ExifTool handles XPKeywords (the Windows keywords) as UCS-2, which cuts
 * emoji to 16 bits: a flag tag came back from the file as two unreadable
 * characters. Windows stores UTF-16; this makes ExifTool do the same.
 */
const CONFIG = String.raw`
%Image::ExifTool::UserDefined = (
    'Image::ExifTool::Exif::Main' => {
        0x9c9e => {
            Name => 'XPKeywords',
            Format => 'undef',
            Writable => 'int8u',
            WriteGroup => 'IFD0',
            ValueConv => '$self->Decode($val,"UTF16","II")',
            ValueConvInv => '$self->Encode($val,"UTF16","II") . "\0\0"',
        },
    },
);
1;
`;

/** Launch arguments that load the config above (-config has to come first). */
export function exiftoolArgs(): string[] {
  const path = join(mkdtempSync(join(tmpdir(), 'ng-exiftool-')), 'exiftool.config');
  writeFileSync(path, CONFIG);
  return ['-config', path, ...DefaultExiftoolArgs];
}
