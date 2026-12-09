import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, Observable, of, Subscription, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AnilistResult, OperationDetail, Plan } from '../core/models';
import { watchOperation } from '../core/operation-watch';
import { BulkForm, buildChanges, emptyBulkForm, splitList } from './bulk-edit.model';
import { PlanView } from './plan-view';

export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const msg = err.error?.message;
    if (Array.isArray(msg)) return msg.join(', ');
    if (typeof msg === 'string') return msg;
    if (Array.isArray(err.error?.errors)) return err.error.errors.map((e: { message: string }) => e.message).join(', ');
    return err.message;
  }
  return String(err);
}

/**
 * Edit several files at once. Always shows a preview (dryRun) first; the
 * operation is queued only after "Apply" and can be undone from Organize.
 */
@Component({
  selector: 'app-bulk-edit',
  imports: [FormsModule, PlanView, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="close()"></div>
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-title">
      <header>
        <h2 id="bulk-title">Edit {{ ids().length }} {{ ids().length === 1 ? 'file' : 'files' }}</h2>
        <button type="button" class="icon" (click)="close()" aria-label="Close">✕</button>
      </header>

      @if (!plan()) {
        <form class="form" (ngSubmit)="preview()">
          <fieldset>
            <legend>Tags, people and characters</legend>
            <label>Add tags <input name="addTags" [(ngModel)]="form.addTags" placeholder="beach, sunset" list="bulk-topics" /></label>
            <label>Remove tags <input name="removeTags" [(ngModel)]="form.removeTags" list="bulk-topics" /></label>
            <label>Add people <input name="addPeople" [(ngModel)]="form.addPeople" placeholder="Ana" list="bulk-people" /></label>
            <label>Remove people <input name="removePeople" [(ngModel)]="form.removePeople" list="bulk-people" /></label>
            <label>
              Add characters
              <input
                name="addCharacters"
                [(ngModel)]="form.addCharacters"
                (ngModelChange)="lookupCharacter($event)"
                placeholder="Asuka Langley (searches AniList too)"
                list="bulk-characters-add"
                autocomplete="off"
              />
            </label>
            <label>Remove characters <input name="removeCharacters" [(ngModel)]="form.removeCharacters" list="bulk-characters" /></label>
          </fieldset>

          <fieldset>
            <legend>Folder</legend>
            <label class="check"><input type="checkbox" name="move" [(ngModel)]="form.move" /> Move to another category</label>
            @if (form.move) {
              <label>Category <input name="category" [(ngModel)]="form.category" list="bulk-categories" placeholder="Empty = unsorted folder" /></label>
              <label>Subcategory <input name="subcategory" [(ngModel)]="form.subcategory" [disabled]="!form.category" /></label>
            }
            <label>
              Primary tag (third folder level)
              <select name="primaryTag" [(ngModel)]="form.primaryTag">
                <option value="keep">Keep</option>
                <option value="set">Set…</option>
                <option value="clear">Remove (move up to the subcategory)</option>
              </select>
            </label>
            @if (form.primaryTag === 'set') {
              <label>Tag <input name="primaryTagValue" [(ngModel)]="form.primaryTagValue" list="bulk-topics" /></label>
            }
          </fieldset>

          <fieldset>
            <legend>Details</legend>
            <label>
              Favorite
              <select name="favorite" [(ngModel)]="form.favorite">
                <option value="keep">Keep</option>
                <option value="yes">Mark as favorite</option>
                <option value="no">Not favorite</option>
              </select>
            </label>
            <label>
              Description
              <select name="description" [(ngModel)]="form.description">
                <option value="keep">Keep</option>
                <option value="set">Set…</option>
                <option value="clear">Remove</option>
              </select>
            </label>
            @if (form.description === 'set') {
              <label class="span">Text <textarea name="descriptionValue" rows="2" [(ngModel)]="form.descriptionValue"></textarea></label>
            }
          </fieldset>

          <fieldset>
            <legend>Date and place</legend>
            <label>
              Date taken
              <select name="date" [(ngModel)]="form.date">
                <option value="keep">Keep</option>
                <option value="set">Set…</option>
                <option value="shift">Shift (wrong camera clock)…</option>
              </select>
            </label>
            @if (form.date === 'set') {
              <label>Local time <input type="datetime-local" step="1" name="dateLocal" [(ngModel)]="form.dateLocal" /></label>
              <label>UTC offset <input name="dateOffset" [(ngModel)]="form.dateOffset" placeholder="-06:00" /></label>
            }
            @if (form.date === 'shift') {
              <label>Hours <input type="number" name="shiftHours" [(ngModel)]="form.shiftHours" /></label>
              <label>Minutes <input type="number" name="shiftMinutes" [(ngModel)]="form.shiftMinutes" /></label>
            }
            <label>
              Location
              <select name="location" [(ngModel)]="form.location">
                <option value="keep">Keep</option>
                <option value="set">Set…</option>
                <option value="clear">Remove</option>
              </select>
            </label>
            @if (form.location === 'set') {
              <label>Latitude, longitude <input name="locationValue" [(ngModel)]="form.locationValue" placeholder="19.4326, -99.1332" /></label>
            }
          </fieldset>

          @for (e of errors(); track e) {
            <p class="error">{{ e }}</p>
          }
          <footer>
            <button type="button" class="btn" (click)="close()">Cancel</button>
            <button type="submit" class="btn primary" [disabled]="busy()">{{ busy() ? 'Preparing…' : 'Preview changes' }}</button>
          </footer>
        </form>
      } @else {
        <app-plan-view [plan]="plan()!" />
        @if (operation(); as op) {
          <p>
            Operation <strong>{{ op.status }}</strong>: {{ doneSteps(op) }} / {{ op.steps.length }} files
            @if (op.status !== 'pending' && op.status !== 'running') {
              · <a routerLink="/organize" [queryParams]="{ tab: 'history' }" (click)="close()">History and undo</a>
            }
          </p>
        }
        @for (e of errors(); track e) {
          <p class="error">{{ e }}</p>
        }
        <footer>
          @if (!operation()) {
            <button type="button" class="btn" (click)="plan.set(null)">Back</button>
            <button type="button" class="btn primary" [disabled]="busy() || !canApply()" (click)="apply()">
              Apply to {{ plan()!.counts.total - plan()!.counts.skipped }} files
            </button>
          } @else {
            <button type="button" class="btn primary" (click)="close()">Close</button>
          }
        </footer>
      }

      <datalist id="bulk-topics">
        @for (t of tags().topics; track t.name) {
          <option [value]="t.name"></option>
        }
      </datalist>
      <datalist id="bulk-people">
        @for (p of tags().people; track p.name) {
          <option [value]="p.name"></option>
        }
      </datalist>
      <datalist id="bulk-characters">
        @for (c of tags().characters; track c.name) {
          <option [value]="c.name"></option>
        }
      </datalist>
      <datalist id="bulk-characters-add">
        @for (c of tags().characters; track c.name) {
          <option [value]="withPrefix(c.name)"></option>
        }
        @for (r of anilist(); track r.id) {
          @if (!r.inCatalog) {
            <option [value]="withPrefix(r.name)">{{ r.series[0] ?? 'AniList' }}</option>
          }
        }
      </datalist>
      <datalist id="bulk-categories">
        @for (c of categories(); track c.name) {
          <option [value]="c.name"></option>
        }
      </datalist>
    </section>
  `,
  styleUrl: './dialog.scss',
})
export class BulkEdit implements OnInit {
  private readonly api = inject(ApiService);
  readonly ids = input.required<string[]>();
  /** Offset used to prefill "Set date" (e.g. the first item's). */
  readonly offset = input<string | null>(null);
  /** Emits true when an operation ran, so the page can reload. */
  readonly closed = output<boolean>();

  readonly tags = toSignal(this.api.tags(), { initialValue: { topics: [], people: [], characters: [] } });
  readonly categories = toSignal(this.api.categories(), { initialValue: [] });

  form: BulkForm = emptyBulkForm();
  readonly plan = signal<Plan | null>(null);
  readonly operation = signal<OperationDetail | null>(null);
  readonly errors = signal<string[]>([]);
  readonly busy = signal(false);
  private watch?: Subscription;

  /** AniList suggestions for the last name typed in "Add characters". */
  readonly anilist = signal<AnilistResult[]>([]);
  /** Every AniList result seen, by lower-case name: picked ones join the catalog on preview. */
  private readonly seen = new Map<string, AnilistResult>();
  private lookupTimer?: ReturnType<typeof setTimeout>;
  private lookupSub?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.watch?.unsubscribe();
      this.lookupSub?.unsubscribe();
      clearTimeout(this.lookupTimer);
    });
  }

  ngOnInit(): void {
    if (this.offset()) this.form.dateOffset = this.offset()!;
  }

  canApply(): boolean {
    const p = this.plan();
    return !!p && p.writable && p.counts.total > p.counts.skipped;
  }

  doneSteps(op: OperationDetail): number {
    return op.steps.filter((s) => s.status === 'done').length;
  }

  /** "a, b, as" -> "a, b, " so a suggestion completes the last name only. */
  withPrefix(name: string): string {
    const parts = this.form.addCharacters.split(',');
    parts.pop();
    return [...parts.map((p) => p.trim()).filter(Boolean), name].join(', ');
  }

  lookupCharacter(value: string): void {
    clearTimeout(this.lookupTimer);
    const last = value.split(',').pop()!.trim();
    if (last.length < 2 || this.seen.has(last.toLowerCase())) return;
    this.lookupTimer = setTimeout(() => {
      this.lookupSub?.unsubscribe();
      this.lookupSub = this.api.lookupCharacters(last).subscribe({
        next: (results) => {
          for (const r of results) this.seen.set(r.name.toLowerCase(), r);
          this.anilist.set(results);
        },
        error: () => this.anilist.set([]),
      });
    }, 450);
  }

  /** Characters picked from AniList join the catalog (name and picture) before planning. */
  private saveAnilistPicks(): Observable<void> {
    const picks = splitList(this.form.addCharacters)
      .map((name) => this.seen.get(name.toLowerCase()))
      .filter((r): r is AnilistResult => !!r && !r.inCatalog);
    if (!picks.length) return of(undefined);
    return forkJoin(picks.map((r) => this.api.createCharacter({ anilistId: r.id }).pipe(catchError(() => of(null))))).pipe(
      map(() => undefined),
    );
  }

  preview(): void {
    const { changes, errors } = buildChanges(this.form);
    this.errors.set(errors);
    if (errors.length) return;
    this.busy.set(true);
    this.saveAnilistPicks().pipe(switchMap(() => this.api.bulkEdit(this.ids(), changes))).subscribe({
      next: (r) => {
        this.plan.set(r.plan);
        this.busy.set(false);
      },
      error: (e) => {
        this.errors.set([errorMessage(e)]);
        this.busy.set(false);
      },
    });
  }

  apply(): void {
    const { changes } = buildChanges(this.form);
    this.busy.set(true);
    this.errors.set([]);
    this.api.bulkEdit(this.ids(), changes, true).subscribe({
      next: (r) => {
        this.plan.set(r.plan);
        this.busy.set(false);
        if (!r.operationId) return;
        this.watch = watchOperation(this.api, r.operationId).subscribe((op) => this.operation.set(op));
      },
      error: (e) => {
        this.errors.set([errorMessage(e)]);
        this.busy.set(false);
      },
    });
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit(!!this.operation());
  }
}
