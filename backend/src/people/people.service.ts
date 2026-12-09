import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model } from 'mongoose';
import { Contact } from '../database/schemas/contact.schema.js';
import { Media } from '../database/schemas/media.schema.js';
import { Tag } from '../database/schemas/tag.schema.js';
import { isTagUsed } from '../common/tag-usage.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  autoLinks,
  toContactDtos,
  toPeopleDtos,
  type ContactDto,
  type ContactRecord,
  type PersonDto,
  type PersonRecord,
} from './people.model.js';

const MAX_AVATAR_BYTES = 256 * 1024;

/**
 * People catalog. Only the index changes here: names in the photos are
 * renamed through PATCH /tags/:key (preview, operation, undo).
 */
@Injectable()
export class PeopleService {
  constructor(
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Contact.name) private readonly contacts: Model<Contact>,
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly settings: SettingsService,
  ) {}

  private async people(): Promise<PersonRecord[]> {
    const docs = await this.tags.find({ kind: 'person' }, { key: 1, name: 1, contactId: 1 }).lean();
    return docs.map((d) => ({ key: d.key, name: d.name, contactId: d.contactId ?? null }));
  }

  private async contactRecords(): Promise<ContactRecord[]> {
    const docs = await this.contacts.find({}, { contactId: 1, name: 1, avatarHash: 1 }).lean();
    return docs.map((d) => ({ contactId: d.contactId, name: d.name, avatarHash: d.avatarHash ?? null }));
  }

  async list(): Promise<PersonDto[]> {
    const hidden = await this.settings.hiddenMediaFilter();
    const [people, contacts, rows] = await Promise.all([
      this.people(),
      this.contactRecords(),
      this.media.aggregate<{ _id: string; n: number }>([
        { $match: { missing: false, ...hidden } },
        { $unwind: '$people' },
        { $group: { _id: { $toLower: '$people' }, n: { $sum: 1 } } },
      ]),
    ]);
    return toPeopleDtos(people, contacts, new Map(rows.map((r) => [r._id, r.n])));
  }

  async listContacts(): Promise<ContactDto[]> {
    const [people, contacts] = await Promise.all([this.people(), this.contactRecords()]);
    return toContactDtos(people, contacts);
  }

  /** Replaces the contact list with the phone's, then links people by exact name. */
  async syncContacts(list: Array<{ id: string; name: string }>): Promise<{ contacts: number; linked: number }> {
    const unique = new Map(list.map((c) => [c.id, c.name.trim()]));
    if (unique.size) {
      await this.contacts.bulkWrite(
        [...unique].map(([contactId, name]) => ({
          updateOne: { filter: { contactId }, update: { $set: { name } }, upsert: true },
        })),
      );
    }
    await this.contacts.deleteMany({ contactId: { $nin: [...unique.keys()] } });

    const links = autoLinks(await this.people(), await this.contactRecords());
    if (links.size) {
      await this.tags.bulkWrite(
        [...links].map(([key, contactId]) => ({ updateOne: { filter: { key }, update: { $set: { contactId } } } })),
      );
    }
    return { contacts: unique.size, linked: links.size };
  }

  /** Adds a person to the catalog (no photo changes), optionally linked to a contact. */
  async create(name: string, contactId?: string | null): Promise<PersonDto> {
    const key = name.toLowerCase();
    const existing = await this.tags.findOne({ key }).lean();
    // An unused topic or character record becomes the person.
    if (existing && existing.kind !== 'person' && (await isTagUsed(this.media, existing.kind, key))) {
      throw new ConflictException(`"${existing.name}" is a ${existing.kind}; change its kind in Organize → Tags`);
    }
    if (contactId) await this.assertContactFree(contactId, key);
    await this.tags.updateOne(
      { key },
      {
        $setOnInsert: { key, name },
        $set: { kind: 'person', ...(contactId !== undefined ? { contactId: contactId ?? null } : {}) },
      },
      { upsert: true },
    );
    return this.get(key);
  }

  /** Links a person to a contact, or unlinks it with null. */
  async link(key: string, contactId: string | null): Promise<PersonDto> {
    const person = await this.tags.findOne({ key: key.toLowerCase(), kind: 'person' }).lean();
    if (!person) throw new NotFoundException(`Person "${key}" not found`);
    if (contactId) await this.assertContactFree(contactId, person.key);
    await this.tags.updateOne({ key: person.key }, { $set: { contactId } });
    return this.get(person.key);
  }

  private async assertContactFree(contactId: string, key: string): Promise<void> {
    if (!(await this.contacts.exists({ contactId }))) throw new NotFoundException('Contact not found; sync contacts first');
    const other = await this.tags.findOne({ contactId, key: { $ne: key } }).lean();
    if (other) throw new ConflictException(`That contact is already linked to "${other.name}"`);
  }

  private async get(key: string): Promise<PersonDto> {
    const person = (await this.list()).find((p) => p.key === key);
    if (!person) throw new NotFoundException(`Person "${key}" not found`);
    return person;
  }

  async setAvatar(contactId: string, base64: string): Promise<{ avatarHash: string }> {
    const data = Buffer.from(base64, 'base64');
    if (!data.length || data.length > MAX_AVATAR_BYTES) throw new BadRequestException('Avatar must be a JPEG up to 256 KB');
    if (data[0] !== 0xff || data[1] !== 0xd8) throw new BadRequestException('Avatar must be a JPEG');
    const avatarHash = createHash('sha256').update(data).digest('hex').slice(0, 12);
    const res = await this.contacts.updateOne({ contactId }, { $set: { avatar: data, avatarHash } });
    if (!res.matchedCount) throw new NotFoundException('Contact not found');
    return { avatarHash };
  }

  async avatar(contactId: string): Promise<Buffer> {
    const doc = await this.contacts.findOne({ contactId }, { avatar: 1 }).lean();
    if (!doc?.avatar) throw new NotFoundException('No avatar');
    return Buffer.from(doc.avatar as unknown as Uint8Array);
  }
}
