import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types, type QueryFilter } from 'mongoose';
import { SettingsService } from '../settings/settings.service.js';
import { copyGroups, type CopyCandidate } from './duplicates.js';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { Media } from '../database/schemas/media.schema.js';
import { Tag } from '../database/schemas/tag.schema.js';
import { afterDateCursor, albumFilter, buildMediaFilter, type DateCursor, type MediaQuery } from './media-query.js';
import { countKinds, type KindRow, type MediaStats } from './media-stats.js';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { hostPath, toMediaDto, type MediaDto, type Page } from './media.dto.js';

@Injectable()
export class MediaService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectConfig() private readonly config: AppConfig,
    private readonly settings: SettingsService,
  ) {}

  /** `extra` adds conditions that are not query parameters (feed periods). */
  async search(query: MediaQuery, extra?: QueryFilter<Media>): Promise<Page<MediaDto>> {
    const base = buildMediaFilter(query, this.config);
    const conditions = [base, await this.settings.hiddenMediaFilter(), ...(extra ? [extra] : [])];
    const objectIds = (ids: Iterable<string>) => [...ids].map((id) => new Types.ObjectId(id));
    if (query.duplicates) {
      const { copies, originals } = await this.allCopies();
      conditions.push({ _id: { $in: objectIds(query.withOriginals ? [...copies, ...originals] : copies) } });
    }
    if (query.similar) {
      const best = await this.bestAmong(await this.media.distinct('similarTo', { missing: false }));
      const versions = { similarTo: { $in: [...best] } };
      conditions.push(query.withOriginals ? { $or: [versions, { _id: { $in: objectIds(best) } }] } : versions);
    }
    const filter = { $and: conditions };
    const cursor = decodeCursor<DateCursor>(query.cursor);
    const finalFilter = cursor ? { $and: [filter, afterDateCursor(cursor)] } : filter;
    const docs = await this.media
      .find(finalFilter)
      .sort({ takenAt: -1, _id: -1 })
      .limit(query.limit + 1)
      .lean();
    const hasMore = docs.length > query.limit;
    const items = docs.slice(0, query.limit);
    const last = items.at(-1);
    const flags = await this.versionFlags(items);
    return {
      items: items.map((d) => ({ ...toMediaDto(d), ...flags(d) })),
      nextCursor:
        hasMore && last
          ? encodeCursor({ t: last.takenAt ? new Date(last.takenAt).toISOString() : null, id: String(last._id) } satisfies DateCursor)
          : null,
    };
  }

  /**
   * Counters of the search page: the files that match the filters by kind
   * (without `type` and `favorite`, so each chip shows its own count) and the
   * library's albums, people and places. Hidden files (#NSFW, #Private) are
   * not counted.
   */
  async stats(query: Omit<MediaQuery, 'cursor' | 'limit'>): Promise<MediaStats> {
    const hidden = await this.settings.hiddenMediaFilter();
    const matching = { $and: [buildMediaFilter({ ...query, type: undefined, favorite: undefined }, this.config), hidden] };
    const visible = { $and: [{ missing: false }, hidden] };
    const inRoot = { $and: [visible, { root: this.config.libraryRoot, category: { $ne: null } }] };
    const unsorted = { $and: [visible, albumFilter(this.config.unsortedFolder, this.config)] };
    const [kinds, categories, hasUnsorted, people, places] = await Promise.all([
      this.media.aggregate<KindRow>([
        { $match: matching },
        { $group: { _id: { type: '$type', favorite: '$favorite' }, n: { $sum: 1 } } },
      ]),
      this.media.distinct('category', inRoot),
      this.media.exists(unsorted),
      this.media.distinct('people', visible),
      this.media.distinct('placeName', { $and: [visible, { placeName: { $nin: [null, ''] } }] }),
    ]);
    return {
      ...countKinds(kinds),
      albums: categories.length + (hasUnsorted ? 1 : 0),
      people: people.length,
      places: places.length,
    };
  }

  async findDoc(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Media not found');
    const doc = await this.media.findById(id).lean();
    if (!doc) throw new NotFoundException('Media not found');
    return doc;
  }

  async get(id: string): Promise<MediaDto & { duplicates: number; windowsPath: string | null }> {
    const doc = await this.findDoc(id);
    const duplicates = (await this.media.countDocuments({ hash: doc.hash, missing: false })) - 1;
    const flags = await this.versionFlags([doc]);
    return {
      ...toMediaDto(doc),
      ...flags(doc),
      duplicates,
      windowsPath: hostPath(this.config.hostPaths[doc.root], doc.path),
    };
  }

  /**
   * The other files with the same content as `id`, the original first. Which one is the
   * original is decided over the whole group; files of hidden tags (#NSFW, #Private) are not listed.
   */
  async copies(id: string): Promise<{ items: Array<MediaDto & { original: boolean }> }> {
    const doc = await this.findDoc(id);
    const [{ copies }, docs] = await Promise.all([
      this.copiesAmong([doc.hash]),
      this.media
        .find({ hash: doc.hash, missing: false, _id: { $ne: doc._id }, ...(await this.settings.hiddenMediaFilter()) })
        .lean(),
    ]);
    const items = docs
      .map((d) => {
        const copy = copies.has(String(d._id));
        return { ...toMediaDto(d), duplicate: copy, original: !copy };
      })
      .sort((a, b) => Number(b.original) - Number(a.original) || a.path.localeCompare(b.path));
    return { items };
  }

  /** The other versions of the same picture, the best first. Files of hidden tags are not listed. */
  async similar(id: string): Promise<{ items: Array<MediaDto & { original: boolean }> }> {
    const doc = await this.findDoc(id);
    const best = doc.similarTo ?? String(doc._id);
    if (!(await this.bestAmong([best])).size) return { items: [] };
    const docs = await this.media
      .find({
        $and: [
          { $or: [{ _id: new Types.ObjectId(best) }, { similarTo: best }] },
          { missing: false, _id: { $ne: doc._id } },
          await this.settings.hiddenMediaFilter(),
        ],
      })
      .lean();
    const items = docs
      .map((d) => {
        const original = String(d._id) === best;
        return { ...toMediaDto(d), similar: !original, original };
      })
      .sort((a, b) => Number(b.original) - Number(a.original) || a.path.localeCompare(b.path));
    return { items };
  }

  /** The badge of each file: a copy, a worse version, or the original / best one of a group. */
  private async versionFlags(docs: Array<{ _id: Types.ObjectId; hash: string; similarTo?: string | null }>) {
    const [{ copies, originals }, best, withSimilar] = await Promise.all([
      this.copiesAmong(docs.map((d) => d.hash)),
      this.bestAmong(docs.map((d) => d.similarTo)),
      this.media.distinct('similarTo', { similarTo: { $in: docs.map((d) => String(d._id)) }, missing: false }),
    ]);
    const bests = new Set<string | null>(withSimilar);
    return (d: { _id: Types.ObjectId; similarTo?: string | null }) => {
      const id = String(d._id);
      return { duplicate: copies.has(id), similar: best.has(d.similarTo ?? ''), hasCopies: originals.has(id), hasSimilar: bests.has(id) };
    };
  }

  /** Which of these best versions are still there: without it, the others are no longer worse versions of anything. */
  private async bestAmong(ids: Array<string | null | undefined>): Promise<Set<string>> {
    const wanted = [...new Set(ids)].filter((id): id is string => id != null && isValidObjectId(id));
    if (!wanted.length) return new Set();
    const docs = await this.media.find({ _id: { $in: wanted.map((id) => new Types.ObjectId(id)) }, missing: false }, { _id: 1 }).lean();
    return new Set(docs.map((d) => String(d._id)));
  }

  /** Which files with these hashes are copies, and which the originals (they may be anywhere in the library). */
  private async copiesAmong(hashes: string[]): Promise<ReturnType<typeof copyGroups>> {
    if (hashes.length === 0) return copyGroups([]);
    return copyGroups(await this.candidates({ hash: { $in: [...new Set(hashes)] } }));
  }

  /** Every copy in the library: files whose content another file already has. */
  private async allCopies(): Promise<ReturnType<typeof copyGroups>> {
    const groups = await this.media.aggregate<{ _id: string }>([
      { $match: { missing: false } },
      { $group: { _id: '$hash', n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ]);
    return this.copiesAmong(groups.map((g) => g._id));
  }

  private async candidates(filter: QueryFilter<Media>): Promise<CopyCandidate[]> {
    const docs = await this.media
      .find({ ...filter, missing: false }, { hash: 1, name: 1, path: 1, mtimeMs: 1 })
      .lean();
    return docs.map((d) => ({ id: String(d._id), hash: d.hash, name: d.name, path: d.path, mtimeMs: d.mtimeMs }));
  }

  /** All topic tags, people and characters with usage counts. */
  async listTags(): Promise<{
    topics: Array<{ name: string; count: number }>;
    people: Array<{ name: string; count: number }>;
    characters: Array<{ name: string; count: number }>;
  }> {
    const visible = { missing: false, ...(await this.settings.hiddenMediaFilter()) };
    const [topics, people, characters, kinds] = await Promise.all([
      this.media.aggregate<{ _id: string; count: number }>([
        { $match: visible },
        { $unwind: '$tags' },
        { $group: { _id: '$tags', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      this.media.aggregate<{ _id: string; count: number }>([
        { $match: visible },
        { $unwind: '$people' },
        { $group: { _id: '$people', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      this.media.aggregate<{ _id: string; count: number }>([
        { $match: visible },
        { $unwind: '$characters' },
        { $group: { _id: '$characters', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ]),
      this.tags.find({}, { key: 1, name: 1, kind: 1 }).lean(),
    ]);
    const declaredPeople = kinds.filter((k) => k.kind === 'person');
    const peopleMap = new Map(people.map((p) => [p._id.toLowerCase(), { name: p._id, count: p.count }]));
    for (const p of declaredPeople) if (!peopleMap.has(p.key)) peopleMap.set(p.key, { name: p.name, count: 0 });
    return {
      topics: topics.map((t) => ({ name: t._id, count: t.count })),
      people: [...peopleMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      characters: withDeclared(characters, kinds.filter((k) => k.kind === 'character')),
    };
  }
}

/** Usage counts plus catalog entries not used by any file yet (count 0), most used first. */
function withDeclared(rows: Array<{ _id: string; count: number }>, declared: Array<{ key: string; name: string }>) {
  const map = new Map(rows.map((r) => [r._id.toLowerCase(), { name: r._id, count: r.count }]));
  for (const d of declared) if (!map.has(d.key)) map.set(d.key, { name: d.name, count: 0 });
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
