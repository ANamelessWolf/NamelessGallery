import { Injectable, signal } from '@angular/core';

/** App-wide media changes that every loaded list must reflect (e.g. deleted files). */
@Injectable({ providedIn: 'root' })
export class MediaEvents {
  readonly deleted = signal<ReadonlySet<string>>(new Set());

  markDeleted(ids: Iterable<string>): void {
    this.deleted.update((current) => new Set([...current, ...ids]));
  }
}
