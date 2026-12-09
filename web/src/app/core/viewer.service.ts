import { Injectable, signal, untracked } from '@angular/core';
import { Media } from './models';

export interface ViewerState {
  items: Media[];
  index: number;
  /** Called when the viewer reaches the end, to load more items. */
  loadMore?: () => void;
}

/** Opens the full-screen viewer from any grid. */
@Injectable({ providedIn: 'root' })
export class ViewerService {
  readonly state = signal<ViewerState | null>(null);

  open(items: Media[], index: number, loadMore?: () => void): void {
    this.state.set({ items, index, loadMore });
  }

  /** Keeps the open viewer in sync when the underlying list grows. */
  updateItems(items: Media[]): void {
    // Called from effects: never track the viewer state (it is written here).
    untracked(() => {
      const s = this.state();
      if (!s || s.items === items) return;
      if (!items.length) {
        this.state.set(null);
        return;
      }
      this.state.set({ ...s, items, index: Math.min(s.index, items.length - 1) });
    });
  }

  /** Drops items (e.g. deleted) from the open viewer. */
  remove(ids: Iterable<string>): void {
    const s = this.state();
    if (!s) return;
    const gone = new Set(ids);
    this.updateItems(s.items.filter((m) => !gone.has(m.id)));
  }

  close(): void {
    this.state.set(null);
  }

  go(delta: number): void {
    const s = this.state();
    if (!s) return;
    const index = Math.min(Math.max(s.index + delta, 0), s.items.length - 1);
    if (index >= s.items.length - 3) s.loadMore?.();
    this.state.set({ ...s, index });
  }
}
