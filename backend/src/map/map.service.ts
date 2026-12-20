import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, type PipelineStage } from 'mongoose';
import { Media } from '../database/schemas/media.schema.js';
import { toMediaDto, type MediaDto } from '../media/media.dto.js';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { buildMediaFilter, type MediaQuery } from '../media/media-query.js';
import { SettingsService } from '../settings/settings.service.js';
import { cellSizeForZoom } from './map-grid.js';

export interface MapCluster {
  lat: number;
  lng: number;
  count: number;
  /** Representative item (favorite first, then newest). */
  cover: MediaDto;
  placeName: string | null;
  /** Bounds of the items in the cluster: [west, south, east, north]. */
  bbox: [number, number, number, number];
}

const MAX_CLUSTERS = 2000;

@Injectable()
export class MapService {
  constructor(
    @InjectModel(Media.name) private readonly media: Model<Media>,
    private readonly settings: SettingsService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  async clusters(query: Omit<MediaQuery, 'cursor' | 'limit'>, zoom: number): Promise<{ cellSize: number; clusters: MapCluster[] }> {
    const cell = cellSizeForZoom(zoom);
    const pipeline: PipelineStage[] = [
      {
        $match: {
          $and: [buildMediaFilter(query, this.config), await this.settings.hiddenMediaFilter(), { location: { $ne: null } }],
        },
      },
      {
        $set: {
          _lng: { $arrayElemAt: ['$location.coordinates', 0] },
          _lat: { $arrayElemAt: ['$location.coordinates', 1] },
        },
      },
      { $sort: { favorite: -1, takenAt: -1 } },
      {
        $group: {
          _id: { x: { $floor: { $divide: ['$_lng', cell] } }, y: { $floor: { $divide: ['$_lat', cell] } } },
          count: { $sum: 1 },
          lng: { $avg: '$_lng' },
          lat: { $avg: '$_lat' },
          west: { $min: '$_lng' },
          east: { $max: '$_lng' },
          south: { $min: '$_lat' },
          north: { $max: '$_lat' },
          cover: { $first: '$$ROOT' },
          placeName: { $first: '$placeName' },
        },
      },
      { $sort: { count: -1 } },
      { $limit: MAX_CLUSTERS },
    ];
    const rows = await this.media.aggregate(pipeline);
    return {
      cellSize: cell,
      clusters: rows.map((r) => ({
        lat: r.lat,
        lng: r.lng,
        count: r.count,
        cover: toMediaDto(r.cover),
        placeName: r.placeName ?? null,
        bbox: [r.west, r.south, r.east, r.north],
      })),
    };
  }
}
