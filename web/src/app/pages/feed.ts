import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { map } from 'rxjs';
import { ApiService } from '../core/api.service';
import { FeedPeriod, Media } from '../core/models';
import { PagedList } from '../core/paged-list';
import { ViewerService } from '../core/viewer.service';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { PostCard } from '../shared/post-card';

const SEED_KEY = 'feedSeed';
const PERIOD_KEY = 'feedPeriod';

export const FEED_PERIODS: Array<{ value: FeedPeriod | null; label: string; hint: string }> = [
  { value: null, label: 'All', hint: 'Every photo' },
  { value: 'week', label: 'This week', hint: 'Taken in this week of the year, any year' },
  { value: 'month', label: 'This month', hint: 'Taken in this month, any year' },
  { value: 'year', label: 'This year', hint: 'Taken this year' },
];

/** Instagram-like feed: one post per item, shuffled with a session seed. */
@Component({
  selector: 'app-feed',
  imports: [InfiniteScroll, PostCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="feed">
      <header class="page-head">
        <div class="title">
          <span class="hud accent">Archive /</span>
          <h1>Feed</h1>
        </div>
        <span class="hud side">Daily mix</span>
        <span class="stripes" aria-hidden="true"></span>
      </header>
      <nav class="periods" aria-label="Feed period">
        @for (p of periods; track p.label) {
          <button type="button" class="chip" [class.active]="period() === p.value" [title]="p.hint" (click)="setPeriod(p.value)">
            {{ p.label }}
          </button>
        }
      </nav>
      @for (m of list.items(); track m.id; let i = $index) {
        <app-post-card [media]="m" (open)="open(i)" (changed)="list.replace($event)" />
      } @empty {
        @if (!list.loading()) {
          @if (period()) {
            <p class="empty">No photos for this period.</p>
          } @else {
            <p class="empty">Nothing here yet. Press <strong>Sync</strong> to scan the library.</p>
          }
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
    .feed { max-width: 620px; margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
    .page-head { margin-bottom: -6px; }
    .periods { display: flex; flex-wrap: wrap; gap: 8px; }
  `,
})
export class Feed {
  private readonly api = inject(ApiService);
  private readonly viewer = inject(ViewerService);
  private seed = sessionStorage.getItem(SEED_KEY);
  readonly periods = FEED_PERIODS;
  readonly period = signal<FeedPeriod | null>((sessionStorage.getItem(PERIOD_KEY) as FeedPeriod | null) || null);

  readonly list = new PagedList<Media>((cursor) =>
    this.api.feed(this.seed, cursor, this.period()).pipe(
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

  setPeriod(period: FeedPeriod | null): void {
    if (period === this.period()) return;
    this.period.set(period);
    if (period) sessionStorage.setItem(PERIOD_KEY, period);
    else sessionStorage.removeItem(PERIOD_KEY);
    // New shuffle for the new period.
    this.seed = null;
    sessionStorage.removeItem(SEED_KEY);
    this.list.reset();
    this.list.loadMore();
    window.scrollTo({ top: 0 });
  }

  open(index: number): void {
    this.viewer.open(this.list.items(), index, () => this.list.loadMore());
  }
}
