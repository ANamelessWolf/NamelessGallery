#!/usr/bin/env node
// Copies the "Date taken" Windows shows (for OneDrive photos without a date
// inside, it lives only in OneDrive's cloud metadata) into the EXIF of files
// whose date in NamelessGallery comes from their modification time. Files with
// a date of their own are left alone.
//
//   npm run onedrive-dates -- "C:\Users\me\OneDrive\Imágenes\Anime"         (preview)
//   npm run onedrive-dates:apply -- "C:\Users\me\OneDrive\Imágenes\Anime"   (write)
//   npm run onedrive-dates -- "C:\...\a.jpg" "C:\...\b.jpg"                     (single files)
//
// Windows only: onedrive-dates.ps1 reads the dates (read-only), then the
// worker's `set-dates` command previews them or, with --apply, writes them as
// one operation that can be undone in Organize -> History.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
// Folders (with their subfolders) and/or single files.
const targets = args.filter((a) => !a.startsWith('--'));
if (!targets.length || process.platform !== 'win32') {
  console.error('Usage (Windows): npm run onedrive-dates[:apply] -- "<folder or file>" ["<folder or file>" ...]');
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'ng-dates-'));
try {
  const all = [];
  for (const [i, target] of targets.entries()) {
    const out = join(temp, `dates-${i}.json`);
    const read = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'onedrive-dates.ps1'), '-Folder', target, '-Out', out],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    if (read.status !== 0) process.exit(read.status ?? 1);
    all.push(...JSON.parse(readFileSync(out, 'utf8')));
  }
  const dates = JSON.stringify(all);
  const write = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'worker', 'node', 'dist/cli.js', 'set-dates', '--from', 'OneDrive', ...(apply ? ['--apply'] : [])],
    { cwd: join(here, '..'), input: dates, stdio: ['pipe', 'inherit', 'inherit'] },
  );
  process.exitCode = write.status ?? 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
