import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Media } from '../core/models';
import { Thumb } from './thumb';

/**
 * Instagram-style square grid. Emits the index of the clicked item, or the id
 * to toggle when selecting (selection mode on, or Ctrl/Cmd + click).
 */
@Component({
  selector: 'app-media-grid',
  imports: [Thumb],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid">
      @for (m of items(); track m.id; let i = $index) {
        <button
          type="button"
          class="cell"
          [class.selected]="selectedIds()?.has(m.id)"
          [class.selecting]="selecting()"
          [attr.aria-pressed]="selecting() ? !!selectedIds()?.has(m.id) : null"
          (click)="onClick($event, m.id, i)"
          [attr.aria-label]="m.name"
        >
          <app-thumb [media]="m" size="medium" />
          @if (selectedIds()?.has(m.id)) {
            <span class="check">✓</span>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .grid { display: grid; gap: 3px; grid-template-columns: repeat(var(--grid-cols, 3), minmax(0, 1fr)); }
    @media (min-width: 900px) { .grid { --grid-cols: 5; } }
    @media (min-width: 1400px) { .grid { --grid-cols: 6; } }
    .cell { position: relative; aspect-ratio: 1; padding: 0; border: 0; cursor: pointer; background: none; }
    .cell app-thumb { width: 100%; height: 100%; }
    .cell:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .cell.selected app-thumb { opacity: .65; }
    .cell.selecting::after { content: ''; position: absolute; top: 6px; right: 6px; width: 18px; height: 18px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 3px #000; }
    .cell.selected.selecting::after { display: none; }
    .check { position: absolute; bottom: 6px; right: 6px; width: 22px; height: 22px; border-radius: 50%; background: var(--accent); color: #fff; display: grid; place-items: center; font-size: .8rem; }
  `,
})
export class MediaGrid {
  readonly items = input.required<Media[]>();
  readonly selectedIds = input<ReadonlySet<string> | null>(null);
  readonly selecting = input(false);
  readonly open = output<number>();
  readonly toggle = output<string>();

  onClick(event: MouseEvent, id: string, index: number): void {
    if (this.selecting() || event.ctrlKey || event.metaKey) this.toggle.emit(id);
    else this.open.emit(index);
  }
}
