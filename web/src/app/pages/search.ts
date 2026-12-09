import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { Media, MediaFilters, MediaType, NO_SUBCATEGORY } from '../core/models';
import { PagedList } from '../core/paged-list';
import { ViewerService } from '../core/viewer.service';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { MediaGrid } from '../shared/media-grid';
import { Selection, SelectionBar } from '../shared/selection';

/** Combinable search: category, subcategory, tags, people, characters, name/text and dates. State lives in the URL. */
@Component({
  selector: 'app-search',
  imports: [FormsModule, MediaGrid, InfiniteScroll, SelectionBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search.html',
  styles: `
    form { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); align-items: end; margin-bottom: 16px; }
    .wide { grid-column: span 2; }
    .row { display: flex; gap: 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .count { margin: 0 0 10px; }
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
  readonly allTags = toSignal(this.api.tags(), { initialValue: { topics: [], people: [], characters: [] } });
  readonly noSub = NO_SUBCATEGORY;

  /** Editable copy of the filters; applied to the URL on submit. */
  form: Record<string, string> = {};

  readonly filters = computed<MediaFilters>(() => ({
    q: this.q() || undefined,
    category: this.category() || undefined,
    sub: this.sub() || undefined,
    tags: (this.tags() ?? '').split(',').filter(Boolean),
    person: (this.person() ?? '').split(',').filter(Boolean),
    character: (this.character() ?? '').split(',').filter(Boolean),
    from: this.from() || undefined,
    to: this.to() || undefined,
    type: (this.type() as MediaType) || undefined,
    favorite: this.favorite() === 'true' ? true : undefined,
  }));

  readonly hasFilters = computed(() => Object.values(this.filters()).some((v) => (Array.isArray(v) ? v.length : v != null)));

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
    const clean = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean).join(',') || null;
    void this.router.navigate([], {
      queryParams: {
        q: this.form['q'] || null,
        category: this.form['category'] || null,
        sub: this.form['category'] ? this.form['sub'] || null : null,
        tags: clean(this.form['tags'] ?? ''),
        person: clean(this.form['person'] ?? ''),
        character: clean(this.form['character'] ?? ''),
        from: this.form['from'] || null,
        to: this.form['to'] || null,
        type: this.form['type'] || null,
        favorite: this.form['favorite'] || null,
      },
    });
  }

  clear(): void {
    void this.router.navigate([], { queryParams: {} });
  }

  addTag(field: 'tags' | 'person' | 'character', value: string): void {
    const current = (this.form[field] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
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
