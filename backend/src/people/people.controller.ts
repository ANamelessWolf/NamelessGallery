import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { tagNameSchema } from '../organize/edit-state.js';
import { PeopleService } from './people.service.js';

// Android lookup keys of contacts merged from several accounts can be long.
const contactIdSchema = z.string().trim().min(1).max(2000);

const syncSchema = z.object({
  contacts: z.array(z.object({ id: contactIdSchema, name: z.string().trim().min(1).max(200) })).max(20000),
});

const createSchema = z.object({ name: tagNameSchema, contactId: contactIdSchema.nullable().optional() });
const linkSchema = z.object({ contactId: contactIdSchema.nullable() });
const avatarSchema = z.object({ data: z.string().min(1).max(400_000) });

/**
 * People catalog and phone contacts. Renaming a person in the photos goes
 * through PATCH /tags/:key (preview and undo).
 */
@Controller()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('people')
  list() {
    return this.people.list();
  }

  @Post('people')
  @HttpCode(200)
  create(@Body({ schema: createSchema }) body: z.infer<typeof createSchema>) {
    return this.people.create(body.name, body.contactId);
  }

  @Patch('people/:key')
  link(@Param('key') key: string, @Body({ schema: linkSchema }) body: z.infer<typeof linkSchema>) {
    return this.people.link(key, body.contactId);
  }

  @Get('contacts')
  contacts() {
    return this.people.listContacts();
  }

  /** The phone sends its whole address book; contacts not in it are removed. */
  @Put('contacts')
  sync(@Body({ schema: syncSchema }) body: z.infer<typeof syncSchema>) {
    return this.people.syncContacts(body.contacts);
  }

  @Put('contacts/:id/avatar')
  setAvatar(@Param('id') id: string, @Body({ schema: avatarSchema }) body: z.infer<typeof avatarSchema>) {
    return this.people.setAvatar(id, body.data);
  }

  @Get('contacts/:id/avatar')
  async avatar(@Param('id') id: string, @Res() res: Response) {
    const data = await this.people.avatar(id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }).send(data);
  }
}
