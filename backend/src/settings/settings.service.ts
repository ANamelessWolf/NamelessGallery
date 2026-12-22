import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type QueryFilter } from 'mongoose';
import { z } from 'zod';
import { escapeRegex } from '../common/cursor.js';
import type { Media } from '../database/schemas/media.schema.js';
import { Setting } from '../database/schemas/setting.schema.js';

export const feedWeightsSchema = z.object({
  recent: z.number().min(0).max(100),
  year: z.number().min(0).max(100),
  older: z.number().min(0).max(100),
});

export const userSettingsSchema = z.object({
  /** "mixed": weighted shuffle. "chronological": newest first. */
  feedMode: z.enum(['mixed', 'chronological']),
  /** Weights for: last 3 months, rest of the last year, older. */
  feedWeights: feedWeightsSchema,
  /** Editor output: "copy" keeps the original next to name_edit.jpg. */
  editMode: z.enum(['copy']),
  /** Files tagged #NSFW are shown only when this is on. */
  showNsfw: z.boolean(),
  /** Files tagged #Private are shown only when this is on. */
  showPrivate: z.boolean(),
  /** Albums (category names, or the unsorted folder) left out of the daily feed. New albums are in. */
  feedHiddenAlbums: z.array(z.string().trim().min(1).max(200)).max(500),
});

export type UserSettings = z.infer<typeof userSettingsSchema>;

export const DEFAULT_SETTINGS: UserSettings = {
  feedMode: 'mixed',
  feedWeights: { recent: 60, year: 25, older: 15 },
  editMode: 'copy',
  showNsfw: false,
  showPrivate: false,
  feedHiddenAlbums: [],
};

/** Tags that hide their files everywhere unless their switch is on. */
export const PRIVACY_TAGS = { showNsfw: 'NSFW', showPrivate: 'Private' } as const;

/** Tags hidden with these settings. A file with any of them is hidden (both tags need both switches). */
export function hiddenTags(settings: Pick<UserSettings, 'showNsfw' | 'showPrivate'>): string[] {
  return (Object.keys(PRIVACY_TAGS) as Array<keyof typeof PRIVACY_TAGS>)
    .filter((key) => !settings[key])
    .map((key) => PRIVACY_TAGS[key]);
}

/** Excludes files with any of `tags` (case-insensitive); `{}` when there are none. */
export function hiddenTagsFilter(tags: string[]): QueryFilter<Media> {
  if (tags.length === 0) return {};
  return { tags: { $nin: tags.map((t) => new RegExp(`^${escapeRegex(t)}$`, 'i')) } };
}

const USER_SETTINGS_KEY = 'user';

@Injectable()
export class SettingsService {
  constructor(@InjectModel(Setting.name) private readonly settings: Model<Setting>) {}

  async get<T>(key: string): Promise<T | null> {
    const doc = await this.settings.findOne({ key }).lean();
    return (doc?.value as T) ?? null;
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.settings.updateOne({ key }, { $set: { value } }, { upsert: true });
  }

  async getUserSettings(): Promise<UserSettings> {
    const stored = (await this.get<Partial<UserSettings>>(USER_SETTINGS_KEY)) ?? {};
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  /** Condition every list of files adds: leaves out the files of hidden tags (#NSFW, #Private). */
  async hiddenMediaFilter(): Promise<QueryFilter<Media>> {
    return hiddenTagsFilter(hiddenTags(await this.getUserSettings()));
  }

  async updateUserSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
    const next = userSettingsSchema.parse({ ...(await this.getUserSettings()), ...patch });
    await this.set(USER_SETTINGS_KEY, next);
    return next;
  }
}
