import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { Operation } from '../database/schemas/operation.schema.js';
import { Source } from '../database/schemas/source.schema.js';
import { LibraryService } from '../library/library.service.js';
import { parseDestination, PlannerService } from './planner.service.js';

export interface SourceDto {
  id: string;
  name: string;
  root: string;
  folder: string;
  destination: string | null;
  autoImport: boolean;
  enabled: boolean;
  /** Files currently waiting in the source. */
  pending: number;
}

/**
 * Import origins. They are derived from the configuration: every inbox folder
 * of the library root (e.g. "Camera Roll") and every other media root
 * (e.g. "Videos"). The user sets a destination and auto-import per source.
 */
@Injectable()
export class SourcesService {
  private readonly logger = new Logger(SourcesService.name);

  constructor(
    @InjectModel(Source.name) private readonly sources: Model<Source>,
    @InjectModel(Media.name) private readonly media: Model<Media>,
    @InjectModel(Operation.name) private readonly operations: Model<Operation>,
    private readonly library: LibraryService,
    private readonly planner: PlannerService,
  ) {}

  /** The sources the configuration defines right now. */
  private configured(): Array<{ name: string; root: string; folder: string }> {
    const lib = this.library.libraryRoot;
    return [
      ...this.library.inboxFolders.map((folder) => ({ name: folder, root: lib, folder })),
      ...Object.keys(this.library.roots)
        .filter((root) => root !== lib)
        .map((root) => ({ name: root, root, folder: '' })),
    ];
  }

  private async sync(): Promise<void> {
    const ops = this.configured().map((s) => ({
      updateOne: {
        filter: { root: s.root, folder: s.folder },
        update: { $setOnInsert: { ...s, destination: null, autoImport: false, enabled: true } },
        upsert: true,
      },
    }));
    if (ops.length) await this.sources.bulkWrite(ops as never);
  }

  async list(): Promise<SourceDto[]> {
    await this.sync();
    const configured = new Set(this.configured().map((s) => `${s.root}\u0000${s.folder}`));
    const docs = (await this.sources.find().sort({ root: 1, folder: 1 }).lean()).filter((d) =>
      configured.has(`${d.root}\u0000${d.folder}`),
    );
    return Promise.all(docs.map(async (d) => ({ ...this.toDto(d), pending: await this.pendingCount(d) })));
  }

  private toDto(d: Source & { _id: unknown }): Omit<SourceDto, 'pending'> {
    return {
      id: String(d._id),
      name: d.name,
      root: d.root,
      folder: d.folder,
      destination: d.destination,
      autoImport: d.autoImport,
      enabled: d.enabled,
    };
  }

  private pendingCount(s: { root: string; folder: string }): Promise<number> {
    const filter: Record<string, unknown> = { root: s.root, missing: false };
    if (s.folder) filter.path = { $regex: `^${s.folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/` };
    return this.media.countDocuments(filter);
  }

  async get(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Source not found');
    const doc = await this.sources.findById(id).lean();
    if (!doc) throw new NotFoundException('Source not found');
    return doc;
  }

  async update(id: string, patch: { destination?: string | null; autoImport?: boolean; enabled?: boolean }) {
    await this.get(id);
    if (patch.destination !== undefined) {
      const d = parseDestination(patch.destination);
      patch.destination = d.category ? [d.category, d.subcategory].filter(Boolean).join('/') : null;
    }
    await this.sources.updateOne({ _id: id }, { $set: patch });
    const doc = await this.get(id);
    return { ...this.toDto(doc), pending: await this.pendingCount(doc) };
  }

  async planImport(id: string, body: { destination?: string | null; mediaIds?: string[]; addTags?: string[] }) {
    const source = await this.get(id);
    return this.planner.planImport(source, {
      destination: body.destination !== undefined ? body.destination : source.destination,
      mediaIds: body.mediaIds,
      addTags: body.addTags,
    });
  }

  /** After a scan: imports sources with auto-import on. Only with MEDIA_MODE=rw. */
  async autoImport(): Promise<string[]> {
    if (!this.library.writable) return [];
    // Never plan on top of an operation that has not finished yet.
    if (await this.operations.exists({ status: { $in: ['pending', 'running'] } })) return [];
    await this.sync();
    const ids: string[] = [];
    for (const source of await this.sources.find({ autoImport: true, enabled: true }).lean()) {
      const plan = await this.planner.planImport(source, { destination: source.destination });
      if (!plan.items.some((i) => !i.skipped)) continue;
      const { operationId } = await this.planner.execute(plan);
      if (operationId) {
        ids.push(operationId);
        this.logger.log(`Auto-import from ${source.name}: operation ${operationId}`);
      }
    }
    return ids;
  }
}
