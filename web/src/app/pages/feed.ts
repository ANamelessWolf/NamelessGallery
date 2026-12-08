import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ApiService } from '../core/api.service';
import { Media } from '../core/models';
import { PagedList } from '../core/paged-list';
import { ViewerService } from '../core/viewer.service';
import { TakenAtPipe } from '../shared/format';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { Thumb } from '../shared/thumb';

const SEED_KEY = 'feedSeed';

/** Instagram-like feed: one post per item, shuffled with a session seed. */
@Component({
  selector: 'app-feed',
  imports: [RouterLink, Thumb, TakenAtPipe, InfiniteScroll],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="feed">
      @for (m of list.items(); track m.id; let i = $index) {
        <article class="post card">
          <header>
            @if (m.category) {
              <a [routerLink]="['/p', m.category]" class="who">
                <strong>{{ m.category }}</strong>
                @if (m.subcategory) {
                  <span class="muted"> · {{ m.subcategory }}</span>
                }
              </a>
            } @else {
              <span class="muted">Not sorted · {{ m.root }}</span>
            }
            <span class="muted small">{{ m.takenAt | takenAt: m.takenAtOffset : false }}</span>
          </header>
          <button type="button" class="media" (click)="open(i)" [style.aspect-ratio]="ratio(m)">
            <app-thumb [media]="m" size="large" />
          </button>
          <footer>
            @if (m.placeName) {
              <p class="small muted">📍 {{ m.placeName }}</p>
            }
            @if (m.description) {
              <p>{{ m.description }}</p>
            }
            <div class="chips">
              @for (t of m.tags; track t) {
                <a class="chip" [routerLink]="['/search']" [queryParams]="{ tags: t }">#{{ t }}</a>
              }
              @for (p of m.people; track p) {
                <a class="chip person" [routerLink]="['/search']" [queryParams]="{ person: p }">{{ p }}</a>
              }
            </div>
          </footer>
        </article>
      } @empty {
        @if (!list.loading()) {
          <p class="empty">Nothing here yet. Press <strong>Sync</strong> to scan the library.</p>
        }
      }
      @if (list.loading()) {
        <p class="loading">Loading…</p>
      }
      @if (list.error()) {
        <p class="error">{{ list.error() }}</p>
      }
      <div class="sentinel" appInfiniteScroll (reached)="list.loadMore()"></div>
    </div>
  `,
  styles: `
    .feed { max-width: 620px; margin: 0 auto; display: grid; gap: 20px; }
    .post { padding: 0; overflow: hidden; }
    header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 12px 14px; }
    .media { display: block; width: 100%; padding: 0; border: 0; background: var(--surface-2); cursor: zoom-in; max-height: 80vh; }
    .media app-thumb { width: 100%; height: 100%; }
    footer { padding: 10px 14px 14px; }
    footer p { margin: 0 0 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  `,
})
export class Feed {
  private readonly api = inject(ApiService);
  private readonly viewer = inject(ViewerService);
  private seed = sessionStorage.getItem(SEED_KEY);

  readonly list = new PagedList<Media>((cursor) =>
    this.api.feed(this.seed, cursor).pipe(
      map((page) => {
        if (this.seed !== page.seed) {
          this.seed = page.seed;
          sessionStorage.setItem(SEED_KEY, page.seed);
        }
        return page;
      }),
    ),
  );

  constructor() {
    this.list.loadMore();
    effect(() => this.viewer.updateItems(this.list.items()));
  }

  ratio(m: Media): string {
    return m.width && m.height ? `${m.width} / ${m.height}` : '1';
  }

  open(index: number): void {
    this.viewer.open(this.list.items(), index, () => this.list.loadMore());
  }
}
