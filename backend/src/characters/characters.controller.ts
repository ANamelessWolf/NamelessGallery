import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { tagNameSchema } from '../organize/edit-state.js';
import { CharactersService } from './characters.service.js';

const lookupSchema = z.object({ q: z.string().trim().min(2).max(100) });
const createSchema = z
  .object({ name: tagNameSchema.optional(), anilistId: z.number().int().positive().optional() })
  .refine((b) => b.name || b.anilistId, 'Give a name or an AniList id');

/** Characters catalog; AniList lookup for names and pictures. */
@Controller('characters')
export class CharactersController {
  constructor(private readonly characters: CharactersService) {}

  @Get()
  list() {
    return this.characters.list();
  }

  /** Searches AniList (cached on the server). Only `q` is sent there. */
  @Get('lookup')
  lookup(@Query({ schema: lookupSchema }) query: z.infer<typeof lookupSchema>) {
    return this.characters.lookup(query.q);
  }

  /** Adds a character to the catalog (no file changes); with `anilistId` its picture is saved. */
  @Post()
  @HttpCode(200)
  create(@Body({ schema: createSchema }) body: z.infer<typeof createSchema>) {
    return this.characters.create(body);
  }

  @Get(':key/image')
  async image(@Param('key') key: string, @Res() res: Response) {
    const { stream, contentType, size } = await this.characters.image(key);
    res.set({ 'Content-Type': contentType, 'Content-Length': String(size), 'Cache-Control': 'private, max-age=604800' });
    stream.pipe(res);
  }
}
