import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { CategorySummary } from '../core/models';
import { formatDateRange } from '../shared/format';
import { Icon } from '../shared/icon';
import { Thumb } from '../shared/thumb';

export type AlbumSort = 'updated' | 'name' | 'size';

/** Filters and orders albums as the albums page does. Pure, so it is unit-tested. */
export function arrangeAlbums(list: CategorySummary[], filter: string, sort: AlbumSort): CategorySummary[] {
  const q = filter.trim().toLocaleLowerCase();
  const shown = q ? list.filter((c) => c.name.toLocaleLowerCase().includes(q) || c.places.some((p) => p.toLocaleLowerCase().includes(q))) : [...list];
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
  if (sort === 'size') shown.sort((a, b) => b.count - a.count);
  if (sort === 'updated') shown.sort((a, b) => (b.latestAt ?? '').localeCompare(a.latestAt ?? ''));
  return shown;
}

/** Every category is an album: cover, count, date range and places. */
@Component({
  selector: 'app-profiles',
  imports: [RouterLink, Thumb, Icon, FormsModule, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="page-head">
      <div class="title">
        <span class="hud accent">Archive /</span>
        <h1>Albums</h1>
      </div>
      <span class="hud side">Library of albums</span>
      @if (categories(); as list) {
        <span class="hud totals">Total {{ list.length }} albums / {{ total() | number }} items</span>
      }
    </header>

    <div class="toolbar">
      <label class="filter">
        <app-icon name="search" />
        <input [ngModel]="filter()" (ngModelChange)="filter.set($event)" placeholder="Filter albums or places…" aria-label="Filter albums or places" />
      </label>
      <label class="sort">
        <span class="hud">Sort</span>
        <select [ngModel]="sort()" (ngModelChange)="sort.set($event)" aria-label="Sort albums">
          <option value="updated">Updated</option>
          <option value="name">Name</option>
          <option value="size">Most files</option>
        </select>
      </label>
      <div class="views" role="group" aria-label="View">
        <button type="button" class="chip" [class.active]="view() === 'grid'" (click)="view.set('grid')" title="Cards" aria-label="Cards"><app-icon name="grid" /></button>
        <button type="button" class="chip" [class.active]="view() === 'list'" (click)="view.set('list')" title="List" aria-label="List"><app-icon name="list" /></button>
      </div>
    </div>

    @if (categories(); as list) {
      <div [class]="view() === 'grid' ? 'cards' : 'rows'">
        @for (c of shown(); track c.name) {
          <a class="album panel" [routerLink]="['/p', c.name]">
            <div class="cover">
              @if (c.cover) {
                <app-thumb [media]="c.cover" [size]="view() === 'grid' ? 'medium' : 'small'" />
              }
              <span class="count"><app-icon name="image" /> {{ c.count | number }}</span>
            </div>
            <div class="info">
              <strong class="name">{{ c.name }}</strong>
              <span class="meta">
                @if (range(c); as r) {
                  <span><app-icon name="calendar" /> {{ r }}</span>
                }
                @if (c.places.length) {
                  <span class="places"><app-icon name="pin" /> {{ c.places.join(', ') }}</span>
                } @else if (c.subcategories) {
                  <span><app-icon name="folder" /> {{ c.subcategories }} highlights</span>
                }
              </span>
            </div>
          </a>
        } @empty {
          @if (list.length) {
            <p class="empty">No album matches “{{ filter() }}”.</p>
          } @else {
            <p class="empty">No categories yet. Create folders inside the library (e.g. <code>Viajes\\Oaxaca 2025</code>) and press Sync.</p>
          }
        }
      </div>
    } @else {
      <p class="loading">Loading…</p>
    }
  `,
  styles: `
    .page-head { display: flex; align-items: flex-end; gap: 20px; margin: 8px 0 16px; flex-wrap: wrap; }
    .page-head h1 { font-size: 2.6rem; line-height: 1; margin: 2px 0 0; text-transform: uppercase; }
    .page-head .accent { color: var(--accent); }
    .page-head .side { padding-left: 20px; border-left: 1px solid var(--border); }
    .page-head .totals { margin-left: auto; color: var(--text); }
    .toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
    .filter { flex: 1; min-width: 220px; display: flex; flex-direction: row; align-items: center; gap: 10px; padding: 0 12px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--muted); font-size: 1.05rem; }
    .filter:focus-within { border-color: var(--accent); }
    .filter input { flex: 1; border: 0; background: none; padding: 10px 0; box-shadow: none; }
    .sort { display: flex; flex-direction: row; align-items: center; gap: 10px; }
    .views { display: flex; gap: 4px; }
    .views .chip { padding: 7px 9px; font-size: 1.05rem; }
    .cards { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); }
    .rows { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); }
    .album { display: block; padding: 0; overflow: hidden; --cut: 14px; }
    .cover { position: relative; background: var(--surface-2); }
    .cards .cover { aspect-ratio: 16 / 9; }
    .cover app-thumb { width: 100%; height: 100%; }
    .count { position: absolute; bottom: 8px; right: 8px; display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 6px; background: rgb(10 11 14 / .78); border: 1px solid rgb(255 255 255 / .12); font-family: var(--font-title); font-weight: 600; font-size: .95rem; }
    .info { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; padding: 12px 14px 14px 34px; }
    .info::before { content: ''; position: absolute; left: 14px; top: 14px; width: 7px; height: 26px; background: var(--accent); transform: skewX(-20deg); }
    .name { font-family: var(--font-title); font-size: 1.45rem; font-weight: 700; line-height: 1.1; }
    .meta { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--muted); font-size: .88rem; }
    .meta span { display: inline-flex; align-items: center; gap: 5px; }
    .meta .places { display: block !important; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rows .album { display: flex; align-items: center; }
    .rows .cover { width: 92px; height: 92px; flex: none; }
    .rows .count { bottom: 4px; right: 4px; font-size: .8rem; padding: 1px 6px; }
    .rows .info { flex: 1; min-width: 0; }
    @media (max-width: 700px) { .page-head .side { display: none; } .page-head h1 { font-size: 2rem; } .cards { grid-template-columns: 1fr; } }
  `,
})
export class Profiles {
  readonly categories = toSignal(inject(ApiService).categories());
  readonly filter = signal('');
  readonly sort = signal<AlbumSort>('updated');
  readonly view = signal<'grid' | 'list'>('grid');
  readonly shown = computed(() => arrangeAlbums(this.categories() ?? [], this.filter(), this.sort()));
  readonly total = computed(() => (this.categories() ?? []).reduce((n, c) => n + c.count, 0));

  range(c: CategorySummary): string {
    return formatDateRange(c.earliestAt, c.latestAt);
  }
}
