import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { CategoriesService } from './categories.service.js';

const filtersSchema = z.object({ sub: z.string().trim().min(1).max(200) });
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

  /** Tags, people and characters used in one highlight (`sub`, or "__none__" for files directly in the category). */
  @Get(':name/filters')
  filters(@Param('name') name: string, @Query({ schema: filtersSchema }) query: z.infer<typeof filtersSchema>) {
    return this.categories.filters(name, query.sub);
  }

  @Get(':name')
  profile(@Param('name') name: string) {
    return this.categories.profile(name);
  }
}
