import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { CategoriesService } from './categories.service.js';

const suggestionsSchema = z.object({ sub: z.string().trim().min(1).max(200).optional() });

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list() {
    return this.categories.list();
  }

  /** Quick classification shortcuts for files in `name` (no `sub`) or in `name/sub`. */
  @Get(':name/suggestions')
  suggestions(@Param('name') name: string, @Query({ schema: suggestionsSchema }) query: z.infer<typeof suggestionsSchema>) {
    return this.categories.suggestions(name, query.sub ?? null);
  }

  @Get(':name')
  profile(@Param('name') name: string) {
    return this.categories.profile(name);
  }
}
