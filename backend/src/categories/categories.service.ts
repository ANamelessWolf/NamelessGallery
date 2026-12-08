import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type PipelineStage } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { LibraryService } from '../library/library.service.js';
import { toMediaDto, type MediaDto } from '../media/media.dto.js';

export interface CategorySummary {
  name: string;
  count: number;
  photos: number;
  videos: number;
  latestAt: string | null;
  cover: MediaDto | null;
  subcategories: number;
}

export interface SubcategorySummary {
  /** Null = files directly in the category ("No subcategory"). */
  name: string | null;
  count: number;
  latestAt: string | null;
  cover: MediaDto | null;
}

/** Categories are "accounts" (profiles); subcategories are their highlights. */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly library: LibraryService,
  ) {}

  private baseMatch() {
    return { missing: false, root: this.library.libraryRoot, category: { $ne: null } };
  }

  async list(): Promise<CategorySummary[]> {
    const pipeline: PipelineStage[] = [
      { $match: this.baseMatch() },
      { $sort: { favorite: -1, takenAt: -1 } },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          photos: { $sum: { $cond: [{ $eq: ['$type', 'image'] }, 1, 0] } },
          videos: { $sum: { $cond: [{ $eq: ['$type', 'video'] }, 1, 0] } },
          latestAt: { $max: '$takenAt' },
          cover: { $first: '$$ROOT' },
          subs: { $addToSet: '$subcategory' },
        },
      },
      { $sort: { latestAt: -1 } },
    ];
    const rows = await this.media.aggregate(pipeline);
    return rows.map((r) => ({
      name: r._id,
      count: r.count,
      photos: r.photos,
      videos: r.videos,
      latestAt: r.latestAt ? new Date(r.latestAt).toISOString() : null,
      cover: r.cover ? toMediaDto(r.cover) : null,
      subcategories: (r.subs as Array<string | null>).filter((s) => s != null).length,
    }));
  }

  async profile(name: string): Promise<{
    category: CategorySummary;
    subcategories: SubcategorySummary[];
    tags: Array<{ name: string; count: number }>;
    people: Array<{ name: string; count: number }>;
  }> {
    const match = { ...this.baseMatch(), category: name };
    const [summary] = (await this.list()).filter((c) => c.name === name);
    if (!summary) throw new NotFoundException('Category not found');

    const [subs, tags, people] = await Promise.all([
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
        { $sort: { latestAt: -1 } },
      ]),
      this.media.aggregate([
        { $match: match },
        { $unwind: '$tags' },
        { $group: { _id: '$tags', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 50 },
      ]),
      this.media.aggregate([
        { $match: match },
        { $unwind: '$people' },
        { $group: { _id: '$people', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 50 },
      ]),
    ]);

    return {
      category: summary,
      subcategories: subs.map((s) => ({
        name: s._id,
        count: s.count,
        latestAt: s.latestAt ? new Date(s.latestAt).toISOString() : null,
        cover: s.cover ? toMediaDto(s.cover) : null,
      })),
      tags: tags.map((t) => ({ name: t._id, count: t.count })),
      people: people.map((p) => ({ name: p._id, count: p.count })),
    };
  }
}
