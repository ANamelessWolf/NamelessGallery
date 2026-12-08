import { Module } from '@nestjs/common';
import { OrganizeController } from './organize.controller.js';
import { PlannerService } from './planner.service.js';
import { SourcesService } from './sources.service.js';
import { TagsService } from './tags.service.js';

/** Planning side of organizing (API and worker). Execution lives in the worker. */
@Module({
  providers: [PlannerService, SourcesService, TagsService],
  exports: [PlannerService, SourcesService, TagsService],
})
export class OrganizeCoreModule {}

@Module({
  imports: [OrganizeCoreModule],
  controllers: [OrganizeController],
})
export class OrganizeModule {}
