import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { Tag, type TagKind } from '../database/schemas/tag.schema.js';
import type { Changes } from './edit-state.js';
import { PlannerService, type Plan } from './planner.service.js';

export interface TagDto {
  key: string;
  name: string;
  kind: TagKind;
  count: number;
  /** Files where it names the folder (topics and characters). */
  primaryCount: number;
}

const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactName = (name: string) => new RegExp(`^${escapeRegex(name)}$`, 'i');

/** Tag management: declare people, rename. Changes to files go through a plan. */
@Injectable()
export class TagsService {
  constructor(
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly planner: PlannerService,
  ) {}

  async list(): Promise<TagDto[]> {
    const [docs, topics, people, characters, primary] = await Promise.all([
      this.tags.find().lean(),
      this.countBy('$tags'),
      this.countBy('$people'),
      this.countBy('$characters'),
      this.media.aggregate<{ _id: string; n: number }>([
        { $match: { missing: false, primaryTag: { $ne: null } } },
        { $group: { _id: { $toLower: '$primaryTag' }, n: { $sum: 1 } } },
      ]),
    ]);
    const primaryBy = new Map(primary.map((p) => [p._id, p.n]));
    return docs
      .map((d) => ({
        key: d.key,
        name: d.name,
        kind: d.kind,
        count: { topic: topics, person: people, character: characters }[d.kind].get(d.key) ?? 0,
        primaryCount: d.kind !== 'person' ? (primaryBy.get(d.key) ?? 0) : 0,
      }))
      .filter((t) => t.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  private async countBy(field: '$tags' | '$people' | '$characters'): Promise<Map<string, number>> {
    const rows = await this.media.aggregate<{ _id: string; n: number }>([
      { $match: { missing: false } },
      { $unwind: field },
      { $group: { _id: { $toLower: field }, n: { $sum: 1 } } },
    ]);
    return new Map(rows.map((r) => [r._id, r.n]));
  }

  private async find(key: string) {
    const doc = await this.tags.findOne({ key: key.toLowerCase() }).lean();
    if (!doc) throw new NotFoundException(`Tag "${key}" not found`);
    return doc;
  }

  /**
   * Plans a rename and/or a kind change. Files carrying the tag are rewritten;
   * when a tag becomes a person, files in its folder move up one level.
   */
  async planUpdate(key: string, patch: { name?: string; kind?: TagKind }): Promise<{ plan: Plan; tag: Tag }> {
    const tag = await this.find(key);
    const changes: Changes = {};
    const name = patch.name?.trim();
    if (name && name !== tag.name) {
      const clash = await this.tags.findOne({ key: name.toLowerCase() }).lean();
      if (clash && clash.key !== tag.key && clash.kind !== (patch.kind ?? tag.kind)) {
        throw new BadRequestException(`"${clash.name}" already exists as a ${clash.kind}`);
      }
      changes.renameTag = { from: tag.name, to: name };
    }
    const finalName = name || tag.name;
    if (patch.kind && patch.kind !== tag.kind) {
      // Through topic: person <-> character is "back to topic" + "topic to".
      if (tag.kind === 'person') changes.personToTag = finalName;
      if (tag.kind === 'character') changes.characterToTag = finalName;
      if (patch.kind === 'person') changes.tagToPerson = finalName;
      if (patch.kind === 'character') changes.tagToCharacter = finalName;
    }
    const field = { topic: 'tags', person: 'people', character: 'characters' }[tag.kind];
    const ids = (await this.media.find({ [field]: exactName(tag.name), missing: false }, { _id: 1 }).lean()).map((d) =>
      String(d._id),
    );
    const nextTag: Tag = { key: finalName.toLowerCase(), name: finalName, kind: patch.kind ?? tag.kind };
    if (!Object.keys(changes).length || !ids.length) {
      return {
        plan: {
          kind: 'bulk-edit',
          summary: `Update tag "${tag.name}"`,
          request: { tag: tag.key, ...patch },
          writable: true,
          items: [],
          counts: { total: 0, moves: 0, metadata: 0, skipped: 0 },
          warnings: [],
        },
        tag: nextTag,
      };
    }
    const what = [
      changes.renameTag ? `rename "${tag.name}" to "${finalName}"` : null,
      changes.tagToPerson ? `mark "${finalName}" as a person` : null,
      changes.tagToCharacter ? `mark "${finalName}" as a character` : null,
      (changes.personToTag || changes.characterToTag) && patch.kind === 'topic' ? `mark "${finalName}" as a topic` : null,
    ].filter(Boolean);
    const plan = await this.planner.planBulk(ids, changes, { summary: `Tags: ${what.join(', ')}` });
    // Undo puts the tag record back (see OperationRunnerService.finishUndo).
    plan.request = {
      ...plan.request,
      tag: tag.key,
      patch,
      previousTag: { key: tag.key, name: tag.name, kind: tag.kind },
      nextTag: nextTag,
    };
    return { plan, tag: nextTag };
  }

  /** Saves the tag record (the files are handled by the operation). */
  async saveTag(oldKey: string, next: Tag): Promise<void> {
    if (next.key !== oldKey) {
      const old = await this.tags.findOneAndDelete({ key: oldKey }).lean();
      const contactId = next.kind === 'person' ? (old?.contactId ?? null) : null;
      await this.tags.updateOne({ key: next.key }, { $set: { name: next.name, kind: next.kind, contactId } }, { upsert: true });
    } else {
      await this.tags.updateOne(
        { key: oldKey },
        { $set: { name: next.name, kind: next.kind, ...(next.kind !== 'person' ? { contactId: null } : {}) } },
      );
    }
  }
}
