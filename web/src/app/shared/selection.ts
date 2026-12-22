import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { ApiService } from '../core/api.service';
import { MediaEvents } from '../core/media-events';
import { deleteMedia } from './delete-media';
import { Media } from '../core/models';
import { BulkEdit, commonFolder } from './bulk-edit';

/** Selected media ids of one page. */
export class Selection {
  readonly active = signal(false);
  readonly ids = signal<ReadonlySet<string>>(new Set());
  readonly count = computed(() => this.ids().size);

  toggle(id: string): void {
    const next = new Set(this.ids());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.ids.set(next);
    this.active.set(true);
  }

  selectAll(ids: string[]): void {
    this.ids.set(new Set([...this.ids(), ...ids]));
    this.active.set(true);
  }

  clear(): void {
    this.ids.set(new Set());
    this.active.set(false);
  }
}

/** "Select" button, then a sticky bar with the count and "Edit…". */
@Component({
  selector: 'app-selection-bar',
  imports: [BulkEdit],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let sel = selection();
    @if (!sel.active()) {
      <button type="button" class="btn" (click)="sel.active.set(true)">Select</button>
    } @else {
      <div class="bar">
        <strong>{{ sel.count() }} selected</strong>
        <button type="button" class="btn" (click)="sel.selectAll(itemIds())">Select all {{ itemIds().length }} {{ selectable() && itemIds().length < items().length ? 'copies' : 'loaded' }}</button>
        <span class="grow"></span>
        <button type="button" class="btn primary" [disabled]="!sel.count()" (click)="editing.set(true)">Edit…</button>
        <button type="button" class="btn danger" [disabled]="!sel.count() || deleting()" (click)="delete()">
          {{ deleting() ? 'Deleting…' : 'Delete' }}
        </button>
        <button type="button" class="btn" (click)="sel.clear()">Cancel</button>
      </div>
    }
    @if (editing()) {
      <app-bulk-edit [ids]="selectedList()" [offset]="firstOffset()" [folder]="selectedFolder()" (closed)="onClosed($event)" />
    }
  `,
  styles: `
    :host { display: contents; }
    .bar { position: sticky; top: 58px; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; margin-bottom: 8px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; }
    .grow { flex: 1; }
  `,
})
export class SelectionBar {
  readonly selection = input.required<Selection>();
  readonly items = input.required<Media[]>();
  /** What "Select all" takes; every item by default. */
  readonly selectable = input<Media[] | null>(null);
  /** Emits after an operation ran, so the page reloads its list. */
  readonly changed = output<void>();
  readonly editing = signal(false);
  readonly deleting = signal(false);
  private readonly api = inject(ApiService);
  private readonly events = inject(MediaEvents);

  readonly itemIds = computed(() => (this.selectable() ?? this.items()).map((m) => m.id));
  readonly selectedList = computed(() => [...this.selection().ids()]);
  readonly firstOffset = computed(() => {
    const ids = this.selection().ids();
    return this.items().find((m) => ids.has(m.id))?.takenAtOffset ?? null;
  });

  /** The folder all selected files share (null when they differ or some are not loaded). */
  readonly selectedFolder = computed(() => {
    const ids = this.selection().ids();
    const picked = this.items().filter((m) => ids.has(m.id));
    return picked.length === ids.size ? commonFolder(picked) : null;
  });

  async delete(): Promise<void> {
    this.deleting.set(true);
    const deleted = await deleteMedia(this.api, this.events, this.selectedList());
    this.deleting.set(false);
    if (deleted) this.selection().clear();
  }

  onClosed(ran: boolean): void {
    this.editing.set(false);
    if (ran) {
      this.selection().clear();
      this.changed.emit();
    }
  }
}
