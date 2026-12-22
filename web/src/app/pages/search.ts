import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { combineLatest, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { MediaEvents } from '../core/media-events';
import { Media, MediaFilters, MediaType, NO_SUBCATEGORY } from '../core/models';
import { joinNames, splitNames, splitTyped } from '../core/names';
import { PagedList } from '../core/paged-list';

type NameField = 'tags' | 'person' | 'character';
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
  private readonly events = inject(MediaEvents);
  /** Names and counts; read again after files are edited or deleted. */
  readonly allTags = toSignal(
    combineLatest([toObservable(this.events.edited), toObservable(this.events.deleted)]).pipe(switchMap(() => this.api.tags())),
    { initialValue: { topics: [], people: [], characters: [] } },
  );
  readonly noSub = NO_SUBCATEGORY;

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
