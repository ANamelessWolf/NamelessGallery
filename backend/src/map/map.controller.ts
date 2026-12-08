import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { mediaQuerySchema } from '../media/media-query.js';
import { MapService } from './map.service.js';

const mapQuerySchema = mediaQuerySchema.omit({ cursor: true, limit: true }).extend({
  zoom: z.coerce.number().min(0).max(22).default(3),
});

@Controller('map')
export class MapController {
  constructor(private readonly map: MapService) {}

  /** Photo groups by area for the visible bbox and zoom. */
  @Get()
  clusters(@Query({ schema: mapQuerySchema }) query: z.infer<typeof mapQuerySchema>) {
    const { zoom, ...filters } = query;
    return this.map.clusters(filters, zoom);
  }
}
