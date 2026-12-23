import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { combineLatest, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { MediaEvents } from '../core/media-events';
import { Media, MediaFilters, MediaStats, MediaType, NO_SUBCATEGORY } from '../core/models';
import { joinNames, splitNames, splitTyped } from '../core/names';
import { PagedList } from '../core/paged-list';

type NameField = 'tags' | 'person' | 'character';
/** Kind chips: all files, photos, videos or favorites. */
export type Kind = 'all' | 'image' | 'video' | 'favorite';
/** Filter chips, each with its own panel. */
export type FilterGroup = 'people' | 'characters' | 'tags' | 'dates' | 'album';

/** How many results the counters give for a kind (and favorites only, when asked). */
export function countFor(s: MediaStats, type: MediaType | undefined, favorite: boolean): number {
  if (favorite) return type === 'image' ? s.favoriteImages : type === 'video' ? s.favoriteVideos : s.favoriteImages + s.favoriteVideos;
  return type === 'image' ? s.images : type === 'video' ? s.videos : s.images + s.videos;
}
import { ViewerService } from '../core/viewer.service';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { MediaGrid } from '../shared/media-grid';
import { Icon, IconName } from '../shared/icon';
import { Selection, SelectionBar } from '../shared/selection';

/** Combinable search: category, subcategory, tags, people, characters, name/text and dates. State lives in the URL. */
@Component({
  selector: 'app-search',
  imports: [FormsModule, MediaGrid, InfiniteScroll, SelectionBar, Icon, DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search.html',
  styles: `
    .page-head { display: flex; align-items: flex-end; gap: 24px; margin: 8px 0 18px; }
    .page-head h1 { font-size: 2.6rem; line-height: 1; margin: 2px 0 0; text-transform: uppercase; }
    .page-head .accent { color: var(--accent); }
    .page-head .side { display: grid; gap: 2px; padding-left: 20px; border-left: 1px solid var(--border); }
    .page-head .stripes { margin-left: auto; align-self: center; }
    .searchbar { display: flex; align-items: center; gap: 12px; padding: 4px 16px; border: 1px solid var(--accent); border-radius: 10px; background: var(--surface); box-shadow: 0 0 0 3px var(--accent-soft), 0 0 24px rgb(255 122 26 / .08); margin-bottom: 14px; font-size: 1.2rem; }
    .searchbar input { flex: 1; border: 0; background: none; padding: 12px 0; font-size: 1.05rem; box-shadow: none; }
    .searchbar input:focus { box-shadow: none; }
    .searchbar .clear { border: 0; background: none; color: var(--muted); cursor: pointer; display: flex; padding: 6px; }
    .searchbar .clear:hover { color: var(--text); }
    .chips-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .chip.big { padding: 8px 16px; font-size: .98rem; }
    .chip small { color: var(--muted); font-size: .78rem; }
    .chip.active small { color: inherit; opacity: .8; }
    .chip .set { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chev { font-size: .85em; transition: transform .15s; }
    .chev.open { transform: rotate(180deg); }
    .filter-panel { display: grid; gap: 12px; margin: 4px 0 14px; max-width: 900px; }
    .filter-panel .fields { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
    .row { display: flex; gap: 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .stats { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); margin: 6px 0 4px; }
    .stats .stat { width: 100%; }
    @media (max-width: 700px) {
      .page-head .side, .page-head .stripes { display: none; }
      .page-head h1 { font-size: 2rem; }
      .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
  `,
})
export class Search {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly viewer = inject(ViewerService);

  // Query params (component input binding).
  readonly q = input<string>();
  readonly category = input<string>();
  readonly sub = input<string>();
  readonly tags = input<string>();
  readonly person = input<string>();
  readonly character = input<string>();
  readonly from = input<string>();
  readonly to = input<string>();
  readonly type = input<string>();
  readonly favorite = input<string>();

  readonly categories = toSignal(this.api.categories(), { initialValue: [] });
  private readonly events = inject(MediaEvents);
  /** Names and counts; read again after files are edited or deleted. */
  readonly allTags = toSignal(
    combineLatest([toObservable(this.events.edited), toObservable(this.events.deleted)]).pipe(switchMap(() => this.api.tags())),
    { initialValue: { topics: [], people: [], characters: [] } },
  );
  readonly noSub = NO_SUBCATEGORY;

  readonly kinds: ReadonlyArray<{ key: Kind; label: string; icon: IconName }> = [
    { key: 'all', label: 'All', icon: 'grid' },
    { key: 'image', label: 'Photos', icon: 'image' },
    { key: 'video', label: 'Videos', icon: 'video' },
    { key: 'favorite', label: 'Favorites', icon: 'star' },
  ];

  readonly groups: ReadonlyArray<{ key: FilterGroup; label: string; icon: IconName }> = [
    { key: 'people', label: 'People', icon: 'person' },
    { key: 'characters', label: 'Characters', icon: 'mask' },
    { key: 'tags', label: 'Tags', icon: 'tag' },
    { key: 'dates', label: 'Dates', icon: 'calendar' },
    { key: 'album', label: 'Album', icon: 'folder' },
  ];

  /** The filter panel that is open, if any. */
  readonly openGroup = signal<FilterGroup | null>(null);

  readonly kind = computed<Kind>(() => {
    const f = this.filters();
    if (f.favorite && !f.type) return 'favorite';
    return f.type ?? 'all';
  });

  /** Editable copy of the filters; applied to the URL on submit. */
  form: Record<string, string> = {};

  readonly filters = computed<MediaFilters>(() => ({
    q: this.q() || undefined,
    category: this.category() || undefined,
    sub: this.sub() || undefined,
    tags: splitNames(this.tags()),
    person: splitNames(this.person()),
    character: splitNames(this.character()),
    from: this.from() || undefined,
    to: this.to() || undefined,
    type: (this.type() as MediaType) || undefined,
    favorite: this.favorite() === 'true' ? true : undefined,
  }));

  readonly hasFilters = computed(() => Object.values(this.filters()).some((v) => (Array.isArray(v) ? v.length : v != null)));

  /** Counters for the current filters; read again after files are edited or deleted. */
  readonly stats = toSignal(
    combineLatest([toObservable(this.filters), toObservable(this.events.edited), toObservable(this.events.deleted)]).pipe(
      switchMap(([f]) => this.api.mediaStats(f)),
    ),
    { initialValue: null },
  );

  readonly resultCount = computed(() => {
    const s = this.stats();
    const f = this.filters();
    return s ? countFor(s, f.type, !!f.favorite) : null;
  });

  readonly list = new PagedList<Media>((cursor) => this.api.media(this.filters(), cursor));
  readonly selection = new Selection();

  constructor() {
    effect(() => {
      const f = this.filters();
      this.form = {
        q: f.q ?? '',
        category: f.category ?? '',
        sub: f.sub ?? '',
        tags: (f.tags ?? []).join(', '),
        person: (f.person ?? []).join(', '),
        character: (f.character ?? []).join(', '),
        from: f.from ?? '',
        to: f.to ?? '',
        type: f.type ?? '',
        favorite: f.favorite ? 'true' : '',
      };
      const load = this.hasFilters();
      untracked(() => {
        this.list.reset();
        if (load) this.list.loadMore();
      });
    });
    effect(() => this.viewer.updateItems(this.list.items()));
  }

  apply(): void {
    const clean = (field: NameField) => joinNames(this.typed(field)) || null;
    void this.router.navigate([], {
      queryParams: {
        q: this.form['q'] || null,
        category: this.form['category'] || null,
        sub: this.form['category'] ? this.form['sub'] || null : null,
        tags: clean('tags'),
        person: clean('person'),
        character: clean('character'),
        from: this.form['from'] || null,
        to: this.form['to'] || null,
        type: this.form['type'] || null,
        favorite: this.form['favorite'] || null,
      },
    });
  }

  kindCount(s: MediaStats, kind: Kind): number {
    return kind === 'favorite' ? countFor(s, undefined, true) : countFor(s, kind === 'all' ? undefined : kind, false);
  }

  setKind(kind: Kind): void {
    void this.router.navigate([], {
      queryParams: {
        type: kind === 'image' || kind === 'video' ? kind : null,
        favorite: kind === 'favorite' ? 'true' : null,
      },
      queryParamsHandling: 'merge',
    });
  }

  toggleGroup(group: FilterGroup): void {
    this.openGroup.update((open) => (open === group ? null : group));
  }

  isSet(group: FilterGroup): boolean {
    const f = this.filters();
    switch (group) {
      case 'people':
        return !!f.person?.length;
      case 'characters':
        return !!f.character?.length;
      case 'tags':
        return !!f.tags?.length;
      case 'dates':
        return !!(f.from || f.to);
      case 'album':
        return !!f.category;
    }
  }

  /** What a filter chip shows when it is set: the names, the album or the dates. */
  setLabel(group: FilterGroup): string | null {
    const f = this.filters();
    const names = (list: string[] | undefined) => (list?.length ? (list.length > 2 ? `${list.slice(0, 2).join(', ')} +${list.length - 2}` : list.join(', ')) : null);
    switch (group) {
      case 'people':
        return names(f.person);
      case 'characters':
        return names(f.character);
      case 'tags':
        return names(f.tags);
      case 'dates':
        return f.from || f.to ? `${f.from ?? '…'} – ${f.to ?? '…'}` : null;
      case 'album':
        return f.category ? [f.category, f.sub === NO_SUBCATEGORY ? '(none)' : f.sub].filter(Boolean).join(' / ') : null;
    }
  }

  clearGroup(group: FilterGroup): void {
    const fields: Record<FilterGroup, string[]> = {
      people: ['person'],
      characters: ['character'],
      tags: ['tags'],
      dates: ['from', 'to'],
      album: ['category', 'sub'],
    };
    for (const field of fields[group]) this.form[field] = '';
    this.apply();
  }

  clear(): void {
    void this.router.navigate([], { queryParams: {} });
  }

  /** The names typed in a field; known names with a comma stay whole. */
  private typed(field: NameField): string[] {
    const all = this.allTags();
    const known = { tags: all.topics, person: all.people, character: all.characters }[field].map((n) => n.name);
    return splitTyped(this.form[field] ?? '', known);
  }

  addTag(field: NameField, value: string): void {
    const current = this.typed(field);
    if (!current.includes(value)) current.push(value);
    this.form[field] = current.join(', ');
    this.apply();
  }

  reload(): void {
    this.list.reset();
    this.list.loadMore();
  }

  open(index: number): void {
    this.viewer.open(this.list.items(), index, () => this.list.loadMore());
  }
}
