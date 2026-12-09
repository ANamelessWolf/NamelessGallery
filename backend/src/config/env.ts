import { z } from 'zod';

/** Parses "Main=/media/Main,Videos=/media/Videos" into an ordered map. */
function parseRoots(value: string): Record<string, string> {
  const roots: Record<string, string> = {};
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) throw new Error(`Invalid MEDIA_ROOTS entry "${trimmed}" (expected Name=/path)`);
    roots[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return roots;
}

/** Parses "Main=C:\Photos|Videos=D:\Videos" ("|" cannot appear in Windows paths). Empty paths are dropped. */
function parseHostPaths(value: string): Record<string, string> {
  const paths: Record<string, string> = {};
  for (const part of value.split('|')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const path = part.slice(eq + 1).trim().replace(/[\\/]+$/, '');
    if (path) paths[part.slice(0, eq).trim()] = path;
  }
  return paths;
}

const csv = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const EnvSchema = z.object({
  PORT: z.coerce.number().int().default(3000),
  MONGO_URL: z.string().default('mongodb://localhost:27017/nameless_gallery'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().default(6379),
  MEDIA_MODE: z.enum(['ro', 'rw']).default('ro'),
  MEDIA_ROOTS: z.string().default('Main=/media/Main').transform(parseRoots),
  LIBRARY_ROOT: z.string().default('Main'),
  THUMBS_DIR: z.string().default('/data/thumbs'),
  /** Character pictures downloaded from AniList. */
  CHARACTERS_DIR: z.string().default('/data/characters'),
  WEB_DIR: z.string().optional(),
  PAIRING_SECRET: z.string().min(8, 'PAIRING_SECRET must be at least 8 characters'),
  INBOX_FOLDERS: z.string().default('Camera Roll').transform(csv),
  UNSORTED_FOLDER: z.string().default('_Por clasificar'),
  /** Deleted files are moved here (top folder of each root), so a delete can be undone. */
  TRASH_FOLDER: z.string().trim().min(1).default('_Trash'),
  SCAN_INTERVAL_MINUTES: z.coerce.number().min(0).default(60),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  TZ: z.string().optional(),
  PUBLIC_URLS: z.string().default('').transform(csv),
  MEDIA_HOST_PATHS: z.string().default('').transform(parseHostPaths),
});

export type AppConfig = {
  port: number;
  mongoUrl: string;
  redis: { host: string; port: number };
  mediaMode: 'ro' | 'rw';
  /** Root name -> absolute path inside the container. */
  roots: Record<string, string>;
  /** Name of the root that holds the organized library (categories). */
  libraryRoot: string;
  thumbsDir: string;
  charactersDir: string;
  webDir?: string;
  pairingSecret: string;
  inboxFolders: string[];
  unsortedFolder: string;
  trashFolder: string;
  scanIntervalMinutes: number;
  workerConcurrency: number;
  timeZone?: string;
  /** How phones reach the server (LAN IP, Tailscale...): defaults for the pairing QR. */
  publicUrls: string[];
  /** Root name -> folder on the host (Windows path), to show where a file really is. */
  hostPaths: Record<string, string>;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  const e = parsed.data;
  if (!e.MEDIA_ROOTS[e.LIBRARY_ROOT]) {
    throw new Error(`LIBRARY_ROOT "${e.LIBRARY_ROOT}" is not declared in MEDIA_ROOTS`);
  }
  return {
    port: e.PORT,
    mongoUrl: e.MONGO_URL,
    redis: { host: e.REDIS_HOST, port: e.REDIS_PORT },
    mediaMode: e.MEDIA_MODE,
    roots: e.MEDIA_ROOTS,
    libraryRoot: e.LIBRARY_ROOT,
    thumbsDir: e.THUMBS_DIR,
    charactersDir: e.CHARACTERS_DIR,
    webDir: e.WEB_DIR,
    pairingSecret: e.PAIRING_SECRET,
    inboxFolders: e.INBOX_FOLDERS,
    unsortedFolder: e.UNSORTED_FOLDER,
    trashFolder: e.TRASH_FOLDER,
    scanIntervalMinutes: e.SCAN_INTERVAL_MINUTES,
    workerConcurrency: e.WORKER_CONCURRENCY,
    timeZone: e.TZ,
    hostPaths: e.MEDIA_HOST_PATHS,
    publicUrls: e.PUBLIC_URLS.map((url) => url.replace(/\/+$/, '')),
  };
}
