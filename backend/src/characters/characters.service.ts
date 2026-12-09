import { BadGatewayException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createReadStream } from 'node:fs';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { Model } from 'mongoose';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { Media } from '../database/schemas/media.schema.js';
import { Tag, type AnilistInfo } from '../database/schemas/tag.schema.js';
import { isTagUsed } from '../common/tag-usage.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  ANILIST_URL,
  BY_ID_QUERY,
  isAnilistImage,
  SEARCH_QUERY,
  toAnilistCharacter,
  TtlCache,
  type AnilistCharacter,
} from './anilist.js';

export interface CharacterDto {
  key: string;
  name: string;
  count: number;
  anilistId: number | null;
  nativeName: string | null;
  series: string[];
  /** Saved picture, relative to the server. */
  imageUrl: string | null;
}

/** Results offered while typing; `inCatalog` = already one of yours. */
export type LookupResult = Omit<AnilistCharacter, 'imageUrl'> & { imageUrl: string | null; inCatalog: string | null };

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/**
 * Characters catalog (tags of kind "character"), optionally linked to an
 * AniList character whose picture is kept in CHARACTERS_DIR. Searches are
 * cached for a day; nothing about the library is sent to AniList.
 */
@Injectable()
export class CharactersService {
  private readonly logger = new Logger(CharactersService.name);
  private readonly searches = new TtlCache<AnilistCharacter[]>(24 * 3600_000, 500);

  constructor(
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectConfig() private readonly config: AppConfig,
    private readonly settings: SettingsService,
  ) {}

  async list(): Promise<CharacterDto[]> {
    const hidden = await this.settings.hiddenMediaFilter();
    const [docs, rows] = await Promise.all([
      this.tags.find({ kind: 'character' }).lean(),
      this.media.aggregate<{ _id: string; n: number }>([
        { $match: { missing: false, ...hidden } },
        { $unwind: '$characters' },
        { $group: { _id: { $toLower: '$characters' }, n: { $sum: 1 } } },
      ]),
    ]);
    const counts = new Map(rows.map((r) => [r._id, r.n]));
    return docs
      .map((d) => toDto(d, counts.get(d.key) ?? 0))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  /** AniList search, marked with the catalog entry each result already is. */
  async lookup(query: string): Promise<LookupResult[]> {
    const q = query.trim();
    const key = q.toLowerCase();
    let results = this.searches.get(key);
    if (!results) {
      const data = await this.anilist<{ Page?: { characters?: unknown[] } }>(SEARCH_QUERY, { search: q });
      results = (data.Page?.characters ?? [])
        .map((c) => toAnilistCharacter(c as never))
        .filter((c): c is AnilistCharacter => c != null);
      this.searches.set(key, results);
    }
    const ids = results.map((r) => r.id);
    const names = results.map((r) => r.name.toLowerCase());
    const known = await this.tags
      .find({ kind: 'character', $or: [{ 'anilist.id': { $in: ids } }, { key: { $in: names } }] }, { name: 1, key: 1, anilist: 1 })
      .lean();
    return results.map((r) => {
      const match = known.find((k) => k.anilist?.id === r.id) ?? known.find((k) => k.key === r.name.toLowerCase());
      return { ...r, inCatalog: match?.name ?? null };
    });
  }

  /**
   * Adds a character to the catalog (no file changes). With an AniList id the
   * name, series and picture come from AniList; a catalog entry already
   * linked to that id is returned as is.
   */
  async create(input: { name?: string; anilistId?: number }): Promise<CharacterDto> {
    let name = input.name?.trim() ?? '';
    let anilist: AnilistInfo | null = null;
    if (input.anilistId != null) {
      const linked = await this.tags.findOne({ kind: 'character', 'anilist.id': input.anilistId }).lean();
      if (linked) return this.get(linked.key);
      const data = await this.anilist<{ Character?: unknown }>(BY_ID_QUERY, { id: input.anilistId });
      const character = data.Character ? toAnilistCharacter(data.Character as never) : null;
      if (!character) throw new NotFoundException(`AniList character ${input.anilistId} not found`);
      name ||= character.name;
      anilist = {
        id: character.id,
        nativeName: character.nativeName,
        series: character.series,
        image: await this.saveImage(character).catch((err: Error) => {
          this.logger.warn(`Picture of AniList character ${character.id} not saved: ${err.message}`);
          return null;
        }),
      };
    }
    if (!name) throw new NotFoundException('A name or an AniList id is required');
    const key = name.toLowerCase();
    const existing = await this.tags.findOne({ key }).lean();
    const takeOver = existing != null && existing.kind !== 'character';
    if (takeOver && (await isTagUsed(this.media, existing.kind, key))) {
      throw new ConflictException(`"${existing.name}" is a ${existing.kind}; change its kind in Organize → Tags`);
    }
    await this.tags.updateOne(
      { key },
      {
        $setOnInsert: { key, name },
        // An unused topic or person record becomes the character.
        $set: { kind: 'character', ...(takeOver ? { contactId: null } : {}), ...(anilist ? { anilist } : {}) },
      },
      { upsert: true },
    );
    return this.get(key);
  }

  async get(key: string): Promise<CharacterDto> {
    const found = (await this.list()).find((c) => c.key === key.toLowerCase());
    if (found) return found;
    const doc = await this.tags.findOne({ key: key.toLowerCase(), kind: 'character' }).lean();
    if (!doc) throw new NotFoundException(`Character "${key}" not found`);
    return toDto(doc, 0);
  }

  async image(key: string): Promise<{ stream: Readable; contentType: string; size: number }> {
    const doc = await this.tags.findOne({ key: key.toLowerCase(), kind: 'character' }, { anilist: 1 }).lean();
    const file = doc?.anilist?.image;
    if (!file || !/^anilist-\d+\.(jpg|png|webp|gif)$/.test(file)) throw new NotFoundException('No picture');
    const path = join(this.config.charactersDir, file);
    const info = await stat(path).catch(() => null);
    if (!info) throw new NotFoundException('No picture');
    return { stream: createReadStream(path), contentType: CONTENT_TYPES[file.split('.').pop()!], size: info.size };
  }

  private async saveImage(character: AnilistCharacter): Promise<string | null> {
    if (!character.imageUrl || !isAnilistImage(character.imageUrl)) return null;
    const res = await fetch(character.imageUrl, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ext = IMAGE_TYPES[(res.headers.get('content-type') ?? '').split(';')[0].trim()];
    if (!ext) throw new Error('Not an image');
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > MAX_IMAGE_BYTES) throw new Error('Picture too large');
    await mkdir(this.config.charactersDir, { recursive: true });
    const file = `anilist-${character.id}.${ext}`;
    const tmp = join(this.config.charactersDir, `.${file}.${process.pid}.tmp`);
    await writeFile(tmp, data);
    await rename(tmp, join(this.config.charactersDir, file));
    return file;
  }

  private async anilist<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
      res = await fetch(ANILIST_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw new BadGatewayException(`AniList is not reachable: ${(err as Error).message}`);
    }
    if (res.status === 429) throw new BadGatewayException('AniList rate limit reached; try again in a minute');
    const body = (await res.json().catch(() => null)) as { data?: T; errors?: Array<{ message: string }> } | null;
    if (res.status === 404 && body?.data) return body.data;
    if (!res.ok || !body?.data) {
      throw new BadGatewayException(`AniList error: ${body?.errors?.[0]?.message ?? `HTTP ${res.status}`}`);
    }
    return body.data;
  }
}

function toDto(doc: Tag, count: number): CharacterDto {
  const a = doc.anilist ?? null;
  return {
    key: doc.key,
    name: doc.name,
    count,
    anilistId: a?.id ?? null,
    nativeName: a?.nativeName ?? null,
    series: a?.series ?? [],
    imageUrl: a?.image ? `/api/characters/${encodeURIComponent(doc.key)}/image?v=${a.id}` : null,
  };
}
