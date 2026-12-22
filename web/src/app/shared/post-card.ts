import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, lastValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { MediaEvents } from '../core/media-events';
import { Media } from '../core/models';
import { joinNames } from '../core/names';
import { watchOperation } from '../core/operation-watch';
import { TakenAtPipe } from './format';
import { FolderSuggestions, QuickAction, isActive, quickActions, quickChanges } from './quick-classify';
import { Thumb } from './thumb';

/**
 * One feed post with quick classification: favorite star and shortcuts from
 * the file's folder. Clicks apply right away (no preview), one at a time.
 */
@Component({
  selector: 'app-post-card',
  imports: [RouterLink, Thumb, TakenAtPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = current();
    <article class="post card">
      <header>
        @if (m.category) {
          <a [routerLink]="['/p', m.category]" class="who">
            <strong>{{ m.category }}</strong>
            @if (folder()) {
              <span class="muted"> · {{ folder() }}</span>
            }
          </a>
        } @else {
          <span class="muted">Not sorted · {{ m.root }}</span>
        }
        <span class="muted small">{{ m.takenAt | takenAt: m.takenAtOffset : false }}</span>
      </header>
      <button type="button" class="media" (click)="open.emit()" [style.aspect-ratio]="ratio()">
        <app-thumb [media]="m" size="large" />
      </button>
      <div class="quick">
        <button
          type="button"
          class="star"
          [class.on]="m.favorite"
          [disabled]="!!running()"
          [title]="m.favorite ? 'Remove from favorites' : 'Favorite'"
          (click)="apply({ kind: 'favorite', name: '' })"
        >
          {{ m.favorite ? '★' : '☆' }}
        </button>
        @for (a of actions(); track a.kind + a.name) {
          <button
            type="button"
            class="chip"
            [class.active]="active(a)"
            [class.busy]="isRunning(a)"
            [disabled]="!!running()"
            [title]="hint(a)"
            (click)="apply(a)"
          >
            @switch (a.kind) {
              @case ('tag') {
                #{{ a.name }}
              }
              @case ('person') {
                👤 {{ a.name }}
              }
              @case ('character') {
                🎭 {{ a.name }}
              }
              @case ('primaryTag') {
                🗂 {{ a.name }}
              }
              @default {
                📁 {{ a.name }}
              }
            }
          </button>
        }
      </div>
      @if (error()) {
        <p class="error small">{{ error() }}</p>
      }
      <footer>
        @if (m.placeName) {
          <p class="small muted">📍 {{ m.placeName }}</p>
        }
        @if (m.description) {
          <p>{{ m.description }}</p>
        }
        <div class="chips">
          @for (t of m.tags; track t) {
            <a class="chip" [routerLink]="['/search']" [queryParams]="{ tags: names([t]) }">#{{ t }}</a>
          }
          @for (p of m.people; track p) {
            <a class="chip person" [routerLink]="['/search']" [queryParams]="{ person: names([p]) }">{{ p }}</a>
          }
          @for (c of m.characters ?? []; track c) {
            <a class="chip character" [routerLink]="['/search']" [queryParams]="{ character: names([c]) }">🎭 {{ c }}</a>
          }
        </div>
      </footer>
    </article>
  `,
  styles: `
    .post { padding: 0; overflow: hidden; }
    header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 12px 14px; }
    .media { display: block; width: 100%; padding: 0; border: 0; background: var(--surface-2); cursor: zoom-in; max-height: 80vh; }
    .media app-thumb { width: 100%; height: 100%; }
    .quick { display: flex; gap: 6px; align-items: center; padding: 8px 10px 0; overflow-x: auto; scrollbar-width: thin; }
    .quick .chip { flex: none; border: 1px solid var(--border); cursor: pointer; font: inherit; color: inherit; white-space: nowrap; }
    .quick .chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
    .quick .chip.busy { opacity: 0.6; cursor: progress; }
    .quick button:disabled { cursor: progress; }
    .star { flex: none; border: 0; background: none; font-size: 1.5rem; line-height: 1; cursor: pointer; color: var(--muted, #999); padding: 0 4px; }
    .star.on { color: #f5c518; }
    .error { margin: 6px 14px 0; }
    footer { padding: 10px 14px 14px; }
    footer p { margin: 0 0 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  `,
})
export class PostCard {
  /** A name as a search URL value (names with a comma need it). */
  readonly names = joinNames;
  private readonly api = inject(ApiService);
  private readonly events = inject(MediaEvents);
  readonly media = input.required<Media>();
  readonly open = output<void>();
  /** The file after a shortcut was applied. */
  readonly changed = output<Media>();

  /** Local copy: follows the input, and is updated after each change. */
  readonly current = linkedSignal(() => this.media());
  readonly suggestions = signal<FolderSuggestions | null>(null);
  readonly running = signal<QuickAction | null>(null);
  readonly error = signal<string | null>(null);

  readonly actions = computed(() => quickActions(this.current(), this.suggestions()));
  readonly folder = computed(() => [this.current().subcategory, this.current().primaryTag].filter(Boolean).join(' / '));
  readonly ratio = computed(() => {
    const m = this.current();
    return m.width && m.height ? `${m.width} / ${m.height}` : '1';
  });

  constructor() {
    // Suggestions follow the folder the file is in.
    effect((onCleanup) => {
      const m = this.current();
      if (!m?.category) {
        untracked(() => this.suggestions.set(null));
        return;
      }
      const sub = this.api.suggestions(m.category, m.subcategory).subscribe({
        next: (s) => this.suggestions.set(s),
        error: () => this.suggestions.set(null),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  active(a: QuickAction): boolean {
    return isActive(this.current(), a);
  }

  isRunning(a: QuickAction): boolean {
    const r = this.running();
    return !!r && r.kind === a.kind && r.name === a.name;
  }

  hint(a: QuickAction): string {
    const m = this.current();
    const on = this.active(a);
    switch (a.kind) {
      case 'subcategory':
        return on ? `Move back to ${m.category}` : `Move to ${m.category}/${a.name}`;
      case 'primaryTag':
        return on ? `Take out of the ${a.name} collection (stays in ${m.subcategory})` : `Move to the ${a.name} collection`;
      case 'person':
      case 'character':
        return on ? `Remove ${a.name}` : `Add ${a.name}`;
      case 'tag':
        return on ? `Remove #${a.name}` : `Add #${a.name}`;
      default:
        return '';
    }
  }

  async apply(a: QuickAction): Promise<void> {
    if (this.running()) return;
    const m = this.current();
    this.running.set(a);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.api.bulkEdit([m.id], quickChanges(m, a), true));
      if (result.operationId) {
        const op = await lastValueFrom(watchOperation(this.api, result.operationId, 500));
        if (op.status !== 'done') this.error.set(op.steps.find((s) => s.error)?.error ?? op.error ?? `Operation ${op.status}`);
      } else {
        const warning = [...result.plan.warnings, ...result.plan.items.flatMap((i) => i.warnings)][0];
        if (warning) this.error.set(warning);
      }
      const fresh = await firstValueFrom(this.api.mediaItem(m.id));
      this.current.set(fresh);
      this.events.markEdited();
      this.changed.emit(fresh);
    } catch (err) {
      this.error.set((err as { error?: { message?: string } }).error?.message ?? 'Could not apply the change');
    } finally {
      this.running.set(null);
    }
  }
}
