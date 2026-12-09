import { computed, inject, signal } from '@angular/core';
import { MediaEvents } from './media-events';
import { Observable, Subscription } from 'rxjs';
import { Page } from './models';

/** Cursor-based infinite list backed by signals. */
export class PagedList<T> {
  private readonly loaded = signal<T[]>([]);
  private readonly events = optionalEvents();
  /** Loaded items minus the ones deleted meanwhile. */
  readonly items = computed(() => {
    const items = this.loaded();
    const gone = this.events?.deleted();
    return gone?.size ? items.filter((i) => !gone.has((i as { id?: string }).id ?? '')) : items;
  });
  readonly loading = signal(false);
  readonly done = signal(false);
  readonly error = signal<string | null>(null);
  private cursor: string | null = null;
  private sub: Subscription | null = null;

  constructor(private readonly fetch: (cursor: string | null) => Observable<Page<T>>) {}

  reset(): void {
    this.sub?.unsubscribe();
    this.cursor = null;
    this.loaded.set([]);
    this.done.set(false);
    this.loading.set(false);
    this.error.set(null);
  }

  /** Swaps an item for its updated version (same id). */
  replace(item: T): void {
    const id = (item as { id?: string }).id;
    this.loaded.update((items) => items.map((i) => ((i as { id?: string }).id === id ? item : i)));
  }

  loadMore(): void {
    if (this.loading() || this.done()) return;
    this.loading.set(true);
    this.sub = this.fetch(this.cursor).subscribe({
      next: (page) => {
        this.loaded.update((items) => [...items, ...page.items]);
        this.cursor = page.nextCursor;
        this.done.set(!page.nextCursor);
        this.loading.set(false);
      },
      error: (err: { message?: string }) => {
        this.error.set(err?.message ?? 'Could not load');
        this.loading.set(false);
      },
    });
  }
}

/** MediaEvents when created inside an injection context (components), else null (tests). */
function optionalEvents(): MediaEvents | null {
  try {
    return inject(MediaEvents);
  } catch {
    return null;
  }
}
