#!/usr/bin/env node
// Read-only diagnostics for the media folders mounted in Docker.
//
// For every root given on the command line it:
//   - walks the tree (never writes anything),
//   - counts files by extension and folder depth,
//   - fully reads a sample of files to detect unreadable (e.g. OneDrive
//     cloud-only) files and measure read throughput,
//   - reports folders deeper than the 3-level rule and invalid folder names.
//
// Exit code is 1 when any read error was found.
//
// Usage: node media-check.mjs /media/Main [/media/Secondary ...]
//        SAMPLE_SIZE=200 node media-check.mjs /media/Main

import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, extname, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

const MEDIA_EXT = new Set([
  '.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp', '.gif', '.dng',
  '.mp4', '.mov', '.m4v', '.3gp', '.mkv', '.avi', '.webm',
]);
const SAMPLE_SIZE = Number(process.env.SAMPLE_SIZE ?? 50);
const INVALID_NAME = /[\\/:*?"<>|]/;

async function walk(dir, root, acc) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    acc.errors.push({ path: dir, error: err.code ?? String(err) });
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (INVALID_NAME.test(entry.name)) acc.invalidNames.push(relative(root, full));
      await walk(full, root, acc);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      const rel = relative(root, full);
      const depth = rel.split(sep).length - 1; // number of folders above the file
      acc.files += 1;
      acc.byExt[ext] = (acc.byExt[ext] ?? 0) + 1;
      if (MEDIA_EXT.has(ext)) {
        acc.media.push(full);
        acc.byDepth[depth] = (acc.byDepth[depth] ?? 0) + 1;
        if (depth > 3) acc.tooDeep.add(rel.split(sep).slice(0, 4).join('/'));
      }
    }
  }
}

function sample(list, n) {
  if (list.length <= n) return list;
  const step = list.length / n;
  return Array.from({ length: n }, (_, i) => list[Math.floor(i * step)]);
}

function readFully(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    let bytes = 0;
    createReadStream(path)
      .on('data', (chunk) => {
        bytes += chunk.length;
        hash.update(chunk);
      })
      .on('error', reject)
      .on('end', () => resolve(bytes));
  });
}

async function checkRoot(root) {
  console.log(`\n=== ${root}`);
  try {
    await stat(root);
  } catch (err) {
    console.log(`  cannot access root: ${err.code ?? err}`);
    return 1;
  }
  const acc = { files: 0, media: [], byExt: {}, byDepth: {}, tooDeep: new Set(), invalidNames: [], errors: [] };
  const t0 = Date.now();
  await walk(root, root, acc);
  console.log(`  walked ${acc.files} files (${acc.media.length} media) in ${Date.now() - t0} ms`);
  if (acc.files === 0) {
    console.log('  (empty)');
    return 0;
  }
  console.log('  by extension:', JSON.stringify(acc.byExt));
  console.log('  media by folder depth:', JSON.stringify(acc.byDepth));
  if (acc.tooDeep.size) {
    console.log(`  folders deeper than 3 levels (${acc.tooDeep.size}):`);
    for (const p of [...acc.tooDeep].slice(0, 20)) console.log(`    - ${p}`);
  }
  if (acc.invalidNames.length) console.log('  invalid folder names:', acc.invalidNames.slice(0, 20));

  let readErrors = 0;
  let bytes = 0;
  const picked = sample(acc.media, SAMPLE_SIZE);
  const t1 = Date.now();
  for (const file of picked) {
    try {
      bytes += await readFully(file);
    } catch (err) {
      readErrors += 1;
      console.log(`  READ ERROR ${relative(root, file)}: ${err.code ?? err.message}`);
    }
  }
  const secs = Math.max((Date.now() - t1) / 1000, 0.001);
  console.log(
    `  read ${picked.length - readErrors}/${picked.length} sampled files, ` +
      `${(bytes / 1048576).toFixed(1)} MiB in ${secs.toFixed(1)} s ` +
      `(${(bytes / 1048576 / secs).toFixed(1)} MiB/s)`,
  );
  for (const e of acc.errors) console.log(`  LIST ERROR ${e.path}: ${e.error}`);
  return readErrors + acc.errors.length;
}

const roots = process.argv.slice(2);
if (!roots.length) {
  console.error('usage: node media-check.mjs <root> [root...]');
  process.exit(2);
}
let failures = 0;
for (const root of roots) failures += await checkRoot(root);
console.log(failures ? `\n${failures} error(s) found.` : '\nOK: no errors.');
process.exit(failures ? 1 : 0);
