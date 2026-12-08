import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { z } from 'zod';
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
});

export type UserSettings = z.infer<typeof userSettingsSchema>;

export const DEFAULT_SETTINGS: UserSettings = {
  feedMode: 'mixed',
  feedWeights: { recent: 60, year: 25, older: 15 },
  editMode: 'copy',
};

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

  async updateUserSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
    const next = userSettingsSchema.parse({ ...(await this.getUserSettings()), ...patch });
    await this.set(USER_SETTINGS_KEY, next);
    return next;
  }
}
