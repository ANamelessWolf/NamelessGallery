import { signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { Page } from './models';

/** Cursor-based infinite list backed by signals. */
export class PagedList<T> {
  readonly items = signal<T[]>([]);
  readonly loading = signal(false);
  readonly done = signal(false);
  readonly error = signal<string | null>(null);
  private cursor: string | null = null;
  private sub: Subscription | null = null;

  constructor(private readonly fetch: (cursor: string | null) => Observable<Page<T>>) {}

  reset(): void {
    this.sub?.unsubscribe();
    this.cursor = null;
    this.items.set([]);
    this.done.set(false);
    this.loading.set(false);
    this.error.set(null);
  }

  loadMore(): void {
    if (this.loading() || this.done()) return;
    this.loading.set(true);
    this.sub = this.fetch(this.cursor).subscribe({
      next: (page) => {
        this.items.update((items) => [...items, ...page.items]);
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
