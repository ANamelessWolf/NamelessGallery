import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { MetadataFields, Plan, PlanItem } from '../core/models';

const SHOWN = 100;

/** Describes metadata changes in a few words, e.g. "+tags Beach · favorite". */
export function describeMetadata(m: PlanItem['metadata']): string {
  if (!m) return '';
  const parts: string[] = [];
  const b = m.before;
  const a = m.after;
  const diffList = (label: string, before: string[] = [], after: string[] = []) => {
    const lower = (l: string[]) => new Set(l.map((x) => x.toLowerCase()));
    const bs = lower(before);
    const as = lower(after);
    const added = after.filter((x) => !bs.has(x.toLowerCase()));
    const removed = before.filter((x) => !as.has(x.toLowerCase()));
    if (added.length) parts.push(`+${label} ${added.join(', ')}`);
    if (removed.length) parts.push(`−${label} ${removed.join(', ')}`);
  };
  if ('tags' in a) diffList('tags', b.tags, a.tags);
  if ('people' in a) diffList('people', b.people, a.people);
  if ('characters' in a) diffList('characters', b.characters, a.characters);
  if ('description' in a) parts.push(a.description ? 'description' : 'no description');
  if ('rating' in a) parts.push((a.rating ?? 0) >= 4 ? 'favorite' : 'not favorite');
  if ('takenAt' in a) parts.push(`date ${formatWhen(a)}`);
  if ('location' in a) parts.push(a.location ? `location ${a.location.lat.toFixed(4)}, ${a.location.lng.toFixed(4)}` : 'no location');
  return parts.join(' · ');
}

function formatWhen(f: Partial<MetadataFields>): string {
  if (!f.takenAt) return '—';
  const offset = f.takenAtOffset;
  const date = new Date(f.takenAt);
  if (!offset) return date.toLocaleString();
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  const minutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  const wall = new Date(date.getTime() + minutes * 60_000).toISOString().slice(0, 16).replace('T', ' ');
  return `${wall} (${offset})`;
}

/** Preview of an operation: what moves where and which metadata changes. */
@Component({
  selector: 'app-plan-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = plan();
    <p class="summary">
      <strong>{{ p.summary }}</strong>
      <span class="muted small">
        @if (p.kind !== 'edit') {
        {{ p.counts.moves }} to move · {{ p.counts.metadata }} metadata changes
        @if (p.counts.skipped) {
          · {{ p.counts.skipped }} unchanged
        }
        }
      </span>
    </p>
    @for (w of p.warnings; track w) {
      <p class="warn">{{ w }}</p>
    }
    @if (p.items.length) {
      <div class="table">
        @for (item of visible(); track item.mediaId) {
          <div class="row" [class.skipped]="item.skipped">
            <div class="name">{{ item.name }}</div>
            <div class="detail">
              @if (item.edit && item.to) {
                <div>New copy <span>{{ item.to.root }}/{{ item.to.path }}</span> · {{ item.edit.width }} × {{ item.edit.height }}</div>
              } @else if (item.to) {
                <div><span class="muted">{{ item.from.root }}/{{ dir(item.from.path) }}</span> → <span>{{ item.to.root }}/{{ item.to.path }}</span></div>
              }
              @if (item.remove) {
                <div>Delete <span>{{ item.remove.root }}/{{ item.remove.path }}</span></div>
              }
              @if (item.metadata) {
                <div>{{ describe(item.metadata) }}</div>
              }
              @if (item.skipped) {
                <div class="muted">{{ item.skipped }}</div>
              }
              @for (w of item.warnings; track w) {
                <div class="warn">{{ w }}</div>
              }
            </div>
          </div>
        }
      </div>
      @if (p.items.length > visible().length) {
        <button type="button" class="btn" (click)="showAll.set(true)">Show all {{ p.items.length }}</button>
      }
    }
  `,
  styles: `
    :host { display: block; }
    .summary { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: baseline; margin: 0 0 8px; }
    .warn { color: #ffcc66; margin: 4px 0; font-size: .9rem; }
    .table { max-height: 45vh; overflow: auto; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px; }
    .row { display: grid; grid-template-columns: minmax(120px, 220px) 1fr; gap: 12px; padding: 6px 10px; border-bottom: 1px solid var(--border); font-size: .88rem; }
    .row:last-child { border-bottom: 0; }
    .row.skipped { opacity: .6; }
    .name { font-weight: 600; word-break: break-all; }
    .detail { word-break: break-word; }
  `,
})
export class PlanView {
  readonly plan = input.required<Plan>();
  readonly showAll = signal(false);
  readonly visible = computed(() => (this.showAll() ? this.plan().items : this.plan().items.slice(0, SHOWN)));

  describe = describeMetadata;

  dir(path: string): string {
    const i = path.lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i + 1);
  }
}
