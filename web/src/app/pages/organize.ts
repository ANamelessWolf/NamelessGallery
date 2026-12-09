import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable, Subscription, map } from 'rxjs';
import { ApiService } from '../core/api.service';
import { LibraryStatus, OperationDetail, OperationSummary, Plan, PlanResult, Source, TagInfo, TagKind } from '../core/models';
import { isActive, watchOperation } from '../core/operation-watch';
import { errorMessage } from '../shared/bulk-edit';
import { PlanView } from '../shared/plan-view';

type Tab = 'sources' | 'tags' | 'history' | 'issues';

/** A preview waiting for confirmation, and how to run it. */
interface Pending {
  title: string;
  plan: Plan;
  run: () => Observable<PlanResult>;
  after?: () => void;
}

/**
 * Organize the library: import from sources, manage tags and people, review
 * scan issues and undo past operations. Every change is previewed first.
 */
@Component({
  selector: 'app-organize',
  imports: [FormsModule, RouterLink, PlanView, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './organize.html',
  styleUrl: './organize.scss',
})
export class Organize {
  private readonly api = inject(ApiService);
  readonly tab = input<Tab | undefined>();
  readonly activeTab = computed<Tab>(() => this.tab() ?? 'sources');

  readonly status = signal<LibraryStatus | null>(null);
  readonly sources = signal<Source[]>([]);
  readonly tags = signal<TagInfo[]>([]);
  readonly operations = signal<OperationSummary[]>([]);
  readonly expanded = signal<OperationDetail | null>(null);
  readonly categories = toSignal(this.api.categories(), { initialValue: [] });

  readonly pending = signal<Pending | null>(null);
  readonly running = signal<OperationDetail | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly tagFilter = signal('');
  readonly visibleTags = computed(() => {
    const f = this.tagFilter().trim().toLowerCase();
    return f ? this.tags().filter((t) => t.name.toLowerCase().includes(f)) : this.tags();
  });
  readonly readOnly = computed(() => this.status()?.mediaMode === 'ro');

  /** Edits in progress (source destination, tag rename) keyed by id. */
  readonly drafts: Record<string, string> = {};
  private watch?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.watch?.unsubscribe());
    effect(() => {
      const tab = this.activeTab();
      untracked(() => this.load(tab));
    });
    this.api.status().subscribe((s) => this.status.set(s));
  }

  load(tab: Tab = this.activeTab()): void {
    this.error.set(null);
    const fail = (e: unknown) => this.error.set(errorMessage(e));
    if (tab === 'sources') this.api.sources().subscribe({ next: (s) => this.sources.set(s), error: fail });
    if (tab === 'tags') this.api.tagList().subscribe({ next: (t) => this.tags.set(t), error: fail });
    if (tab === 'history') this.api.operations().subscribe({ next: (o) => this.operations.set(o), error: fail });
    if (tab === 'issues') this.api.status().subscribe({ next: (s) => this.status.set(s), error: fail });
  }

  // Sources

  saveSource(source: Source, patch: Partial<Pick<Source, 'destination' | 'autoImport' | 'enabled'>>): void {
    this.api.updateSource(source.id, patch).subscribe({
      next: (updated) => this.sources.update((list) => list.map((s) => (s.id === updated.id ? updated : s))),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  destinationDraft(source: Source): string {
    return this.drafts[source.id] ?? source.destination ?? '';
  }

  previewImport(source: Source): void {
    const destination = this.destinationDraft(source).trim() || null;
    this.preview(`Import from ${source.name}`, this.api.importSource(source.id, { destination }), () =>
      this.api.importSource(source.id, { destination }, true),
    );
  }

  // Tags

  readonly kinds: TagKind[] = ['topic', 'person', 'character'];
  readonly kindIcon: Record<TagKind, string> = { topic: '#', person: '👤 ', character: '🎭 ' };

  searchParams(tag: TagInfo): Record<string, string> {
    return { [{ topic: 'tags', person: 'person', character: 'character' }[tag.kind]]: tag.name };
  }

  previewTag(tag: TagInfo, patch: { name?: string; kind?: TagKind }): void {
    const title = patch.kind
      ? `Mark "${tag.name}" as a ${patch.kind}`
      : `Rename "${tag.name}" to "${patch.name}"`;
    this.preview(title, this.api.updateTag(tag.key, patch), () => this.api.updateTag(tag.key, patch, true));
  }

  rename(tag: TagInfo): void {
    const name = (this.drafts['tag:' + tag.key] ?? '').trim();
    if (!name || name === tag.name) return;
    this.previewTag(tag, { name });
  }

  // History

  toggleOperation(op: OperationSummary): void {
    if (this.expanded()?.id === op.id) {
      this.expanded.set(null);
      return;
    }
    this.api.operation(op.id).subscribe((d) => this.expanded.set(d));
  }

  previewUndo(op: OperationSummary): void {
    this.preview(`Undo "${op.summary}"`, this.api.undo(op.id), () => this.api.undo(op.id, true));
  }

  // Issues

  /** Person folders: move their files up one level (the person stays in PersonInImage). */
  previewFlatten(folder: string): void {
    const parts = folder.split('/');
    const root = this.status()?.libraryRoot;
    const ids$ = this.api.media({ root, folder }, null, 200).pipe(map((page) => page.items.map((m) => m.id)));
    this.busy.set(true);
    ids$.subscribe({
      next: (ids) => {
        this.busy.set(false);
        if (!ids.length) {
          this.error.set('No files found in that folder; run Sync first');
          return;
        }
        const changes = { placement: { category: parts[0], subcategory: parts[1] } };
        this.preview(`Move ${folder} up to ${parts[0]}/${parts[1]}`, this.api.bulkEdit(ids, changes), () =>
          this.api.bulkEdit(ids, changes, true),
        );
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  // Preview / confirm

  private preview(title: string, request: Observable<PlanResult>, run: () => Observable<PlanResult>): void {
    this.busy.set(true);
    this.error.set(null);
    this.running.set(null);
    request.subscribe({
      next: (r) => {
        this.busy.set(false);
        this.pending.set({ title, plan: r.plan, run });
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  canConfirm(p: Pending): boolean {
    return p.plan.writable && p.plan.counts.total > p.plan.counts.skipped;
  }

  confirm(): void {
    const p = this.pending();
    if (!p) return;
    this.busy.set(true);
    p.run().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.pending.set({ ...p, plan: r.plan });
        if (!r.operationId) {
          this.pending.set(null);
          this.load();
          return;
        }
        this.watch?.unsubscribe();
        this.watch = watchOperation(this.api, r.operationId).subscribe({
          next: (op) => {
            this.running.set(op);
            if (!isActive(op.status)) {
              this.pending.set(null);
              this.api.status().subscribe((s) => this.status.set(s));
              this.load();
            }
          },
        });
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  cancel(): void {
    this.pending.set(null);
  }

  doneSteps(op: OperationDetail): number {
    return op.steps.filter((s) => s.status === 'done').length;
  }

  statusClass(status: string): string {
    if (status === 'done') return 'ok';
    if (status === 'failed') return 'bad';
    if (status === 'partial' || status === 'partially-undone') return 'warn';
    return '';
  }
}
