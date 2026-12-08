#!/usr/bin/env node
// Generates a synthetic sample library for development and tests, so the real
// library is never used for write tests.
//
//   cd backend && node scripts/make-sample-library.mjs [outDir]
//
// Default outDir: ../sample-library  (git-ignored)
// Creates Pictures/ (library), Videos/ and Secondary/ with photos and videos
// carrying tags, people, dates, GPS and ratings. Needs ffmpeg in PATH for videos.

import { spawnSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { ExifTool } from 'exiftool-vendored';

const out = resolve(process.argv[2] ?? join(import.meta.dirname, '..', '..', 'sample-library'));
const exiftool = new ExifTool({ maxProcs: 2 });

const OAXACA = { lat: 17.0732, lon: -96.7266 };
const CDMX = { lat: 19.4326, lon: -99.1332 };
const PARIS = { lat: 48.8566, lon: 2.3522 };

function daysAgo(n, hour = 12) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 15, 1, 0);
  return d;
}

function exifDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fileStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const photos = [
  { dir: 'Pictures/Viajes/Oaxaca 2025/comida', date: daysAgo(400, 14), tags: ['comida', 'mercado'], people: ['Ana'], gps: OAXACA, rating: 5, description: 'Tlayudas en el mercado' },
  { dir: 'Pictures/Viajes/Oaxaca 2025/comida', date: daysAgo(400, 15), tags: ['comida'], gps: OAXACA },
  { dir: 'Pictures/Viajes/Oaxaca 2025', date: daysAgo(399, 10), tags: ['paisaje'], gps: OAXACA, w: 3000, h: 4000 },
  { dir: 'Pictures/Viajes/Oaxaca 2025', date: daysAgo(398, 9), people: ['Ana', 'Luis'], gps: OAXACA },
  { dir: 'Pictures/Viajes/Oaxaca 2025/Ana', date: daysAgo(398, 11), people: ['Ana'], gps: OAXACA },
  { dir: 'Pictures/Viajes/CDMX', date: daysAgo(200, 12), tags: ['museo'], gps: CDMX },
  { dir: 'Pictures/Viajes/CDMX', date: daysAgo(199, 18), tags: ['noche', 'calle'], gps: CDMX, orientation: 6 },
  { dir: 'Pictures/Viajes/París', date: daysAgo(900, 16), tags: ['torre'], gps: PARIS, rating: 4 },
  { dir: 'Pictures/Viajes', date: daysAgo(30, 8), tags: ['aeropuerto'] },
  { dir: 'Pictures/Familia/Navidad', date: daysAgo(350, 21), tags: ['cena'], people: ['Luis'] },
  { dir: 'Pictures/Familia/Navidad', date: daysAgo(350, 22), tags: ['regalos'] },
  { dir: 'Pictures/Familia/Cumpleaños/pastel', date: daysAgo(60, 19), tags: ['pastel', 'fiesta'], people: ['Ana'], rating: 5 },
  { dir: 'Pictures/Familia/Viejas/escaneos/1990', date: daysAgo(12000, 12), tags: ['escaneo'] },
  { dir: 'Pictures/Mascotas', date: daysAgo(5, 17), tags: ['perro'] },
  { dir: 'Pictures/Mascotas', date: daysAgo(10, 9), tags: ['perro', 'parque'] },
  { dir: 'Pictures/Camera Roll', date: daysAgo(1, 13) },
  { dir: 'Pictures/Camera Roll', date: daysAgo(2, 20), gps: CDMX },
  { dir: 'Secondary/WhatsApp', date: daysAgo(15, 10), tags: ['meme'] },
];

const videos = [
  { dir: 'Pictures/Viajes/Oaxaca 2025/comida', date: daysAgo(400, 14), codec: 'libx264', tags: ['comida'], gps: OAXACA },
  { dir: 'Pictures/Mascotas', date: daysAgo(3, 18), codec: 'libx265', tags: ['perro'] },
  { dir: 'Videos', date: daysAgo(20, 11), codec: 'libx264' },
];

const palette = ['#e76f51', '#2a9d8f', '#264653', '#e9c46a', '#f4a261', '#8ab17d', '#6d597a', '#b56576'];

async function makePhoto(p, i) {
  const w = p.w ?? 4000;
  const h = p.h ?? 3000;
  const path = join(out, p.dir, `${fileStamp(p.date)}.jpg`);
  await mkdir(dirname(path), { recursive: true });
  const color = palette[i % palette.length];
  const label = [p.dir.split('/').slice(1).join(' / '), (p.tags ?? []).join(', '), (p.people ?? []).join(', ')].filter(Boolean).join('\n');
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#111"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${w * 0.75}" cy="${h * 0.3}" r="${Math.min(w, h) * 0.12}" fill="#fff" opacity="0.25"/>
    ${label
      .split('\n')
      .map((line, n) => `<text x="${w * 0.06}" y="${h * 0.6 + n * h * 0.09}" font-family="sans-serif" font-size="${h * 0.07}" fill="#fff">${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`)
      .join('')}
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toFile(path);

  const tags = {
    DateTimeOriginal: exifDate(p.date),
    CreateDate: exifDate(p.date),
    OffsetTimeOriginal: '-06:00',
    Make: 'samsung',
    Model: 'Sample',
  };
  const subjects = [...(p.tags ?? []), ...(p.people ?? [])];
  if (subjects.length) {
    tags['XMP-dc:Subject'] = subjects;
    tags['IPTC:Keywords'] = p.tags ?? [];
    tags.XPKeywords = (p.tags ?? []).join(';');
  }
  if (p.people?.length) tags['XMP-iptcExt:PersonInImage'] = p.people;
  if (p.gps) {
    // Signed values: exiftool-vendored sets the N/S/E/W refs itself.
    tags.GPSLatitude = p.gps.lat;
    tags.GPSLongitude = p.gps.lon;
  }
  if (p.rating) tags['XMP-xmp:Rating'] = p.rating;
  if (p.description) tags['XMP-dc:Description'] = p.description;
  await exiftool.write(path, tags, { writeArgs: ['-overwrite_original'] });
  // Orientation needs the numeric value (-n).
  if (p.orientation) await exiftool.write(path, { Orientation: p.orientation }, { writeArgs: ['-overwrite_original', '-n'] });
  return path;
}

async function makeVideo(v, i) {
  const path = join(out, v.dir, `${fileStamp(v.date)}.mp4`);
  await mkdir(dirname(path), { recursive: true });
  const color = palette[(i + 3) % palette.length].slice(1);
  const iso = v.date.toISOString().replace(/\.\d+Z$/, 'Z');
  const args = [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=24:duration=3`,
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
    '-vf', `drawbox=x=0:y=0:w=120:h=360:color=0x${color}@0.8:t=fill`,
    '-c:v', v.codec, '-pix_fmt', 'yuv420p',
    ...(v.codec === 'libx265' ? ['-tag:v', 'hvc1'] : []),
    '-c:a', 'aac', '-shortest',
    '-metadata', `creation_time=${iso}`,
    path,
  ];
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${path}`);
  const tags = {};
  const subjects = v.tags ?? [];
  if (subjects.length) tags['XMP-dc:Subject'] = subjects;
  if (v.gps) tags['Keys:GPSCoordinates'] = `${v.gps.lat} ${v.gps.lon}`;
  if (Object.keys(tags).length) await exiftool.write(path, tags, { writeArgs: ['-overwrite_original'] });
  return path;
}

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'Secondary'), { recursive: true });
let i = 0;
for (const p of photos) console.log('photo', await makePhoto(p, i++));
for (const v of videos) console.log('video', await makeVideo(v, i++));
await exiftool.end();
console.log(`\nSample library ready in ${out}`);
console.log(`Set in .env:\n  MEDIA_MAIN=${join(out, 'Pictures')}\n  MEDIA_SECONDARY=${join(out, 'Secondary')}\n  MEDIA_VIDEOS=${join(out, 'Videos')}`);
