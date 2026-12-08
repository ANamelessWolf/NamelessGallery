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
      if (s && s.items !== items) this.state.set({ ...s, items });
    });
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
