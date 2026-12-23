import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import type { FolderSuggestions } from '../shared/quick-classify';
import {
  CategoryProfile,
  CategorySummary,
  Device,
  EditRequest,
  FeedPage,
  LibraryStatus,
  MapCluster,
  Media,
  MediaFilters,
  MediaStats,
  MediaVersion,
  NameCount,
  OperationDetail,
  OperationSummary,
  Page,
  PlanResult,
  Changes,
  Source,
  TagInfo,
  UserSettings,
  FeedPeriod,
  TagKind,
  TagLists,
  AnilistResult,
  CharacterInfo,
} from './models';
import { joinNames } from './names';

/** Query parameters; lists use the server's name-list rule (core/names.ts). */
export function toParams(values: Record<string, unknown>): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(values)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params = params.set(key, joinNames(value.map(String)));
    } else {
      params = params.set(key, String(value));
    }
  }
  return params;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  feed(seed: string | null, cursor: string | null, period: FeedPeriod | null = null, limit = 24): Observable<FeedPage> {
    return this.http.get<FeedPage>('/api/feed', { params: toParams({ seed, cursor, period, limit }) });
  }

  categories(): Observable<CategorySummary[]> {
    return this.http.get<CategorySummary[]>('/api/categories');
  }

  private readonly suggestionCache = new Map<string, Observable<FolderSuggestions>>();

  /** Quick classification shortcuts for files in `category` or `category/sub`. Cached for the session. */
  suggestions(category: string, sub: string | null): Observable<FolderSuggestions> {
    const key = `${category}|${sub ?? ''}`;
    let cached = this.suggestionCache.get(key);
    if (!cached) {
      cached = this.http
        .get<FolderSuggestions>(`/api/categories/${encodeURIComponent(category)}/suggestions`, { params: toParams({ sub }) })
        .pipe(shareReplay(1));
      this.suggestionCache.set(key, cached);
    }
    return cached;
  }

  clearSuggestions(): void {
    this.suggestionCache.clear();
  }

  category(name: string): Observable<CategoryProfile> {
    return this.http.get<CategoryProfile>(`/api/categories/${encodeURIComponent(name)}`);
  }

  media(filters: MediaFilters, cursor: string | null, limit = 60): Observable<Page<Media>> {
    return this.http.get<Page<Media>>('/api/media', { params: toParams({ ...filters, cursor, limit }) });
  }

  /** Counters for the search page, with the same filters as media(). */
  mediaStats(filters: MediaFilters): Observable<MediaStats> {
    return this.http.get<MediaStats>('/api/media/stats', { params: toParams({ ...filters }) });
  }

  mediaItem(id: string): Observable<Media> {
    return this.http.get<Media>(`/api/media/${id}`);
  }

  /** Files with the same content, the original first. */
  copies(id: string): Observable<{ items: MediaVersion[] }> {
    return this.http.get<{ items: MediaVersion[] }>(`/api/media/${id}/copies`);
  }

  /** Other versions of the same picture, the best first. */
  similar(id: string): Observable<{ items: MediaVersion[] }> {
    return this.http.get<{ items: MediaVersion[] }>(`/api/media/${id}/similar`);
  }

  tags(): Observable<TagLists> {
    return this.http.get<TagLists>('/api/media/tags');
  }

  mapClusters(bbox: string, zoom: number, filters: MediaFilters = {}): Observable<{ cellSize: number; clusters: MapCluster[] }> {
    return this.http.get<{ cellSize: number; clusters: MapCluster[] }>('/api/map', {
      params: toParams({ ...filters, bbox, zoom: Math.round(zoom) }),
    });
  }

  status(): Observable<LibraryStatus> {
    return this.http.get<LibraryStatus>('/api/library/status');
  }

  sync(force = false): Observable<{ jobId: string; alreadyQueued: boolean }> {
    return this.http.post<{ jobId: string; alreadyQueued: boolean }>('/api/library/scan', { force });
  }

  settings(): Observable<UserSettings> {
    return this.http.get<UserSettings>('/api/settings');
  }

  updateSettings(patch: Partial<UserSettings>): Observable<UserSettings> {
    return this.http.patch<UserSettings>('/api/settings', patch);
  }

  devices(): Observable<Device[]> {
    return this.http.get<Device[]>('/api/auth/devices');
  }

  createDevice(name: string): Observable<{ token: string; device: { id: string; name: string } }> {
    return this.http.post<{ token: string; device: { id: string; name: string } }>('/api/auth/devices', { name });
  }

  revokeDevice(id: string): Observable<void> {
    return this.http.delete<void>(`/api/auth/devices/${id}`);
  }

  // Organize (phase 3). Every call is a preview unless execute is true.

  bulkEdit(ids: string[], changes: Changes, execute = false): Observable<PlanResult> {
    return this.http.patch<PlanResult>('/api/media/bulk', { ids, changes }, { params: { dryRun: String(!execute) } });
  }

  sources(): Observable<Source[]> {
    return this.http.get<Source[]>('/api/sources');
  }

  updateSource(id: string, patch: Partial<Pick<Source, 'destination' | 'autoImport' | 'enabled'>>): Observable<Source> {
    return this.http.patch<Source>(`/api/sources/${id}`, patch);
  }

  importSource(
    id: string,
    body: { destination?: string | null; mediaIds?: string[]; addTags?: string[] },
    execute = false,
  ): Observable<PlanResult> {
    return this.http.post<PlanResult>(`/api/sources/${id}/import`, body, { params: { dryRun: String(!execute) } });
  }

  tagList(): Observable<TagInfo[]> {
    return this.http.get<TagInfo[]>('/api/tags');
  }

  characters(): Observable<CharacterInfo[]> {
    return this.http.get<CharacterInfo[]>('/api/characters');
  }

  /** AniList search through the server (cached there). Only the text is sent. */
  lookupCharacters(q: string): Observable<AnilistResult[]> {
    return this.http.get<AnilistResult[]>('/api/characters/lookup', { params: { q } });
  }

  /** Adds a character to the catalog; with an AniList id the server saves its name and picture. */
  createCharacter(body: { name?: string; anilistId?: number }): Observable<CharacterInfo> {
    return this.http.post<CharacterInfo>('/api/characters', body);
  }

  updateTag(key: string, patch: { name?: string; kind?: TagKind }, execute = false): Observable<PlanResult> {
    return this.http.patch<PlanResult>(`/api/tags/${encodeURIComponent(key)}`, patch, { params: { dryRun: String(!execute) } });
  }

  operations(before?: string): Observable<OperationSummary[]> {
    return this.http.get<OperationSummary[]>('/api/operations', { params: toParams({ before, limit: 50 }) });
  }

  operation(id: string): Observable<OperationDetail> {
    return this.http.get<OperationDetail>(`/api/operations/${id}`);
  }

  undo(id: string, execute = false): Observable<PlanResult> {
    return this.http.post<PlanResult>(`/api/operations/${id}/undo`, {}, { params: { dryRun: String(!execute) } });
  }

  /** Moves files to the trash folder (undoable). Preview unless `execute`. */
  deleteMedia(ids: string[], execute = false): Observable<PlanResult> {
    return this.http.post<PlanResult>('/api/media/delete', { ids }, { params: { dryRun: String(!execute) } });
  }

  editMedia(id: string, edit: EditRequest, execute = false): Observable<PlanResult> {
    return this.http.post<PlanResult>(`/api/media/${id}/edit`, edit, { params: { dryRun: String(!execute) } });
  }
}
