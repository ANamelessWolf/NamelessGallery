import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type PipelineStage } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { LibraryService } from '../library/library.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { albumFilter, NO_SUBCATEGORY } from '../media/media-query.js';
import { toMediaDto, type MediaDto } from '../media/media.dto.js';

export interface CategorySummary {
  name: string;
  count: number;
  photos: number;
  videos: number;
  latestAt: string | null;
  /** Oldest date taken: with latestAt, the album's date range. */
  earliestAt: string | null;
  /** Most frequent place names, up to three. */
  places: string[];
  cover: MediaDto | null;
  subcategories: number;
}

const ALBUM_PLACES = 3;

export interface SubcategorySummary {
  /** Null = files directly in the category ("No subcategory"). */
  name: string | null;
  count: number;
  latestAt: string | null;
  cover: MediaDto | null;
}

/**
 * Quick classification shortcuts for a file, from where it lives. Most used first.
 * - In the category itself: its subcategories (picking one moves the file there).
 * - In a subcategory: its primary tags (third-level folders; picking one moves
 *   the file there), and the people, characters and secondary tags used in it
 *   (metadata only).
 */
export interface FolderSuggestions {
  subcategories: Array<{ name: string; count: number }>;
  primaryTags: Array<{ name: string; count: number }>;
  people: Array<{ name: string; count: number }>;
  characters: Array<{ name: string; count: number }>;
  tags: Array<{ name: string; count: number }>;
}

/** Tags, people and characters used in a category or one of its highlights, most used first. */
export interface NameFilters {
  tags: Array<{ name: string; count: number }>;
  people: Array<{ name: string; count: number }>;
  characters: Array<{ name: string; count: number }>;
}

const SUGGESTION_LIMIT = 15;
const FILTER_LIMIT = 50;

/** Categories are "accounts" (profiles); subcategories are their highlights. */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly library: LibraryService,
    private readonly settings: SettingsService,
  ) {}

  /** Files a profile shows: present, in the library root, in a category, not hidden (#NSFW, #Private). */
  private async baseMatch() {
    return {
      missing: false,
      root: this.library.libraryRoot,
      category: { $ne: null },
      ...(await this.settings.hiddenMediaFilter()),
    };
  }

  /** The files of one profile: a category, or the unsorted folder, which is listed as one. */
  private async albumMatch(name: string) {
    return { ...(await this.baseMatch()), ...albumFilter(name, this.library) };
  }

  async list(): Promise<CategorySummary[]> {
    const unsorted = this.library.unsortedFolder;
    const [categories, pending] = await Promise.all([
      this.summaries(await this.baseMatch()),
      this.summaries(await this.albumMatch(unsorted)),
    ]);
    // First, while something waits there; then the categories in alphabetical order, ignoring case and accents.
    categories.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
    return [...pending.map((p) => ({ ...p, name: unsorted })), ...categories];
  }

  /** One summary per category among the matching files. */
  private async summaries(match: Record<string, unknown>): Promise<CategorySummary[]> {
    const pipeline: PipelineStage[] = [
      { $match: match },
      { $sort: { favorite: -1, takenAt: -1 } },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          photos: { $sum: { $cond: [{ $eq: ['$type', 'image'] }, 1, 0] } },
          videos: { $sum: { $cond: [{ $eq: ['$type', 'video'] }, 1, 0] } },
          latestAt: { $max: '$takenAt' },
          earliestAt: { $min: '$takenAt' },
          cover: { $first: '$$ROOT' },
          subs: { $addToSet: '$subcategory' },
        },
      },
    ];
    const placesPipeline: PipelineStage[] = [
      { $match: { $and: [match, { placeName: { $nin: [null, ''] } }] } },
      { $group: { _id: { category: '$category', place: '$placeName' }, n: { $sum: 1 } } },
      { $sort: { n: -1, '_id.place': 1 } },
      { $group: { _id: '$_id.category', places: { $push: '$_id.place' } } },
      { $project: { places: { $slice: ['$places', ALBUM_PLACES] } } },
    ];
    const [rows, placeRows] = await Promise.all([
      this.media.aggregate(pipeline),
      this.media.aggregate<{ _id: string | null; places: string[] }>(placesPipeline),
    ]);
    const places = new Map(placeRows.map((p) => [p._id, p.places]));
    return rows.map((r) => ({
      name: r._id,
      count: r.count,
      photos: r.photos,
      videos: r.videos,
      latestAt: r.latestAt ? new Date(r.latestAt).toISOString() : null,
      earliestAt: r.earliestAt ? new Date(r.earliestAt).toISOString() : null,
      places: places.get(r._id) ?? [],
      cover: r.cover ? toMediaDto(r.cover) : null,
      subcategories: (r.subs as Array<string | null>).filter((s) => s != null).length,
    }));
  }

  async profile(name: string): Promise<{ category: CategorySummary; subcategories: SubcategorySummary[] } & NameFilters> {
    const match = await this.albumMatch(name);
    const [summary] = (await this.list()).filter((c) => c.name === name);
    if (!summary) throw new NotFoundException('Category not found');

    const [subs, names] = await Promise.all([
      this.media.aggregate([
        { $match: match },
        { $sort: { favorite: -1, takenAt: -1 } },
        {
          $group: {
            _id: '$subcategory',
            count: { $sum: 1 },
            latestAt: { $max: '$takenAt' },
            cover: { $first: '$$ROOT' },
          },
        },
        // Highlights: most media first; ties by the newest.
        { $sort: { count: -1, latestAt: -1 } },
      ]),
      this.names(match),
    ]);

    return {
      category: summary,
      // Nothing to pick in an album without highlights.
      subcategories: (summary.name === this.library.unsortedFolder ? [] : subs).map((s) => ({
        name: s._id,
        count: s.count,
        latestAt: s.latestAt ? new Date(s.latestAt).toISOString() : null,
        cover: s.cover ? toMediaDto(s.cover) : null,
      })),
      ...names,
    };
  }

  /** Name filters for one highlight: `sub` is a subcategory or "__none__" (files directly in the category). */
  async filters(category: string, sub: string): Promise<NameFilters> {
    return this.names({ ...(await this.albumMatch(category)), subcategory: sub === NO_SUBCATEGORY ? null : sub });
  }

  private async names(match: Record<string, unknown>): Promise<NameFilters> {
    const top = async (field: '$tags' | '$people' | '$characters') => {
      const rows = await this.media.aggregate<{ _id: string; count: number }>([
        { $match: match },
        { $unwind: field },
        { $group: { _id: field, count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: FILTER_LIMIT },
      ]);
      return rows.map((r) => ({ name: r._id, count: r.count }));
    };
    const [tags, people, characters] = await Promise.all([top('$tags'), top('$people'), top('$characters')]);
    return { tags, people, characters };
  }

  async suggestions(category: string, subcategory: string | null): Promise<FolderSuggestions> {
    const match = { ...(await this.baseMatch()), category };
    const count = (field: '$tags' | '$people' | '$characters' | '$subcategory' | '$primaryTag', extra: Record<string, unknown>, limit = SUGGESTION_LIMIT + 1) =>
      this.media.aggregate<{ _id: string; count: number }>([
        { $match: { ...match, ...extra } },
        ...(field === '$tags' || field === '$people' || field === '$characters' ? [{ $unwind: field }] : []),
        { $group: { _id: field, count: { $sum: 1 } } },
        { $match: { _id: { $ne: null } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: limit },
      ]);
    const named = (rows: Array<{ _id: string; count: number }>, skip: string[] = []) =>
      rows
        .filter((r) => !skip.includes(r._id.toLowerCase()))
        .slice(0, SUGGESTION_LIMIT)
        .map((r) => ({ name: r._id, count: r.count }));

    if (!subcategory) {
      return { subcategories: named(await count('$subcategory', {})), primaryTags: [], people: [], characters: [], tags: [] };
    }
    const where = { subcategory };
    const [primary, people, characters, tags] = await Promise.all([
      count('$primaryTag', where, 200),
      count('$people', where),
      count('$characters', where, 200),
      count('$tags', where, 200),
    ]);
    // Folder names (the subcategory and its primary tags) are not offered again as secondary tags.
    const folders = [subcategory, ...primary.map((p) => p._id)].map((n) => n.toLowerCase());
    // A character that names a folder is offered as a primary tag (move), not again as a character.
    return {
      subcategories: [],
      primaryTags: named(primary),
      people: named(people),
      characters: named(characters, folders),
      tags: named(tags, folders),
    };
  }
}

