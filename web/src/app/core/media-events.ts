import { Injectable, signal } from '@angular/core';

/** App-wide media changes that every loaded list must reflect (e.g. deleted files). */
@Injectable({ providedIn: 'root' })
export class MediaEvents {
  readonly deleted = signal<ReadonlySet<string>>(new Set());
  /** Bumped after files were edited: names and counts are read again. */
  readonly edited = signal(0);

  markEdited(): void {
    this.edited.update((n) => n + 1);
  }

  markDeleted(ids: Iterable<string>): void {
    this.deleted.update((current) => new Set([...current, ...ids]));
  }
}
