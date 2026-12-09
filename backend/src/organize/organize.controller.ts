import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { z } from 'zod';
import { Operation } from '../database/schemas/operation.schema.js';
import { LibraryService } from '../library/library.service.js';
import { editSchema } from './edit-geometry.js';
import { changesSchema, folderNameSchema, tagNameSchema } from './edit-state.js';
import { MAX_PLAN_ITEMS, PlannerService } from './planner.service.js';
import { SourcesService } from './sources.service.js';
import { TagsService } from './tags.service.js';

/** Every write is a preview unless the client explicitly sends dryRun=false. */
const dryRunSchema = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v !== 'false');

const bulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_PLAN_ITEMS),
  changes: changesSchema,
});

const deleteSchema = z.object({ ids: z.array(z.string()).min(1).max(MAX_PLAN_ITEMS) });

const destinationSchema = z
  .string()
  .trim()
  .max(250)
  .nullable()
  .refine((v) => !v || v.split('/').every((p) => folderNameSchema.safeParse(p).success), 'Invalid destination');

const sourcePatchSchema = z
  .object({ destination: destinationSchema, autoImport: z.boolean(), enabled: z.boolean() })
  .partial();

const importSchema = z.object({
  destination: destinationSchema.optional(),
  mediaIds: z.array(z.string()).max(MAX_PLAN_ITEMS).optional(),
  addTags: z.array(tagNameSchema).max(20).optional(),
});

const tagPatchSchema = z
  .object({ name: tagNameSchema, kind: z.enum(['topic', 'person', 'character']) })
  .partial()
  .refine((p) => p.name || p.kind, 'Nothing to change');

const listSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.string().datetime().optional(),
});

@Controller()
export class OrganizeController {
  constructor(
    @InjectModel(Operation.name) private readonly operations: Model<Operation>,
    private readonly planner: PlannerService,
    private readonly sources: SourcesService,
    private readonly tags: TagsService,
    private readonly library: LibraryService,
  ) {}

  @Patch('media/bulk')
  async bulk(
    @Body({ schema: bulkSchema }) body: z.infer<typeof bulkSchema>,
    @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean,
  ) {
    const plan = await this.planner.planBulk(body.ids, body.changes);
    return dryRun ? { operationId: null, plan } : this.planner.execute(plan);
  }

  /** Moves files to the trash folder (undoable). */
  @Post('media/delete')
  @HttpCode(200)
  async remove(
    @Body({ schema: deleteSchema }) body: z.infer<typeof deleteSchema>,
    @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean,
  ) {
    const plan = await this.planner.planDelete(body.ids);
    return dryRun ? { operationId: null, plan } : this.planner.execute(plan);
  }

  /** Photo editor: crop / resize into a new JPEG next to the original. */
  @Post('media/:id/edit')
  @HttpCode(200)
  async edit(
    @Param('id') id: string,
    @Body({ schema: editSchema }) body: z.infer<typeof editSchema>,
    @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean,
  ) {
    const plan = await this.planner.planEdit(id, body);
    return dryRun ? { operationId: null, plan } : this.planner.execute(plan);
  }

  @Get('sources')
  listSources() {
    return this.sources.list();
  }

  @Patch('sources/:id')
  updateSource(@Param('id') id: string, @Body({ schema: sourcePatchSchema }) body: z.infer<typeof sourcePatchSchema>) {
    return this.sources.update(id, body);
  }

  @Post('sources/:id/import')
  @HttpCode(200)
  async importSource(
    @Param('id') id: string,
    @Body({ schema: importSchema }) body: z.infer<typeof importSchema>,
    @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean,
  ) {
    const plan = await this.sources.planImport(id, body);
    return dryRun ? { operationId: null, plan } : this.planner.execute(plan);
  }

  @Get('tags')
  listTags() {
    return this.tags.list();
  }

  @Patch('tags/:key')
  async updateTag(
    @Param('key') key: string,
    @Body({ schema: tagPatchSchema }) body: z.infer<typeof tagPatchSchema>,
    @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean,
  ) {
    const { plan, tag } = await this.tags.planUpdate(key, body);
    if (dryRun) return { operationId: null, plan, tag };
    this.library.assertWritable();
    const result = plan.items.length ? await this.planner.execute(plan) : { operationId: null, plan };
    await this.tags.saveTag(key.toLowerCase(), tag);
    return { ...result, tag };
  }

  @Get('operations')
  async listOperations(@Query({ schema: listSchema }) query: z.infer<typeof listSchema>) {
    const filter = query.before ? { createdAt: { $lt: new Date(query.before) } } : {};
    const docs = await this.operations
      .find(filter, { steps: 0, request: 0 })
      .sort({ createdAt: -1 })
      .limit(query.limit)
      .lean();
    const counts = await this.operations.aggregate<{ _id: unknown; total: number; done: number; failed: number }>([
      { $match: { _id: { $in: docs.map((d) => d._id) } } },
      {
        $project: {
          total: { $size: '$steps' },
          done: { $size: { $filter: { input: '$steps', cond: { $eq: ['$$this.status', 'done'] } } } },
          failed: { $size: { $filter: { input: '$steps', cond: { $eq: ['$$this.status', 'failed'] } } } },
        },
      },
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c]));
    return docs.map((d) => {
      const c = byId.get(String(d._id));
      return {
        id: String(d._id),
        kind: d.kind,
        status: d.status,
        summary: d.summary,
        undoOf: d.undoOf,
        undoneBy: d.undoneBy,
        error: d.error,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        steps: { total: c?.total ?? 0, done: c?.done ?? 0, failed: c?.failed ?? 0 },
        canUndo: d.kind !== 'undo' && !d.undoneBy && ['done', 'partial', 'failed'].includes(d.status),
      };
    });
  }

  @Get('operations/:id')
  async getOperation(@Param('id') id: string) {
    const op = await this.planner.findOperation(id);
    return {
      id: String(op._id),
      kind: op.kind,
      status: op.status,
      summary: op.summary,
      request: op.request,
      undoOf: op.undoOf,
      undoneBy: op.undoneBy,
      error: op.error,
      createdAt: op.createdAt,
      updatedAt: op.updatedAt,
      steps: op.steps,
      canUndo: op.kind !== 'undo' && !op.undoneBy && ['done', 'partial', 'failed'].includes(op.status),
    };
  }

  @Post('operations/:id/undo')
  @HttpCode(200)
  async undo(@Param('id') id: string, @Query('dryRun', { schema: dryRunSchema }) dryRun: boolean) {
    const plan = await this.planner.planUndo(id);
    return dryRun ? { operationId: null, plan } : this.planner.execute(plan);
  }
}
