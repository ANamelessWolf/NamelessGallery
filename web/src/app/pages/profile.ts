import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { Media, NO_SUBCATEGORY } from '../core/models';
import { joinNames, splitNames } from '../core/names';
import { PagedList } from '../core/paged-list';
import { ViewerService } from '../core/viewer.service';
import { InfiniteScroll } from '../shared/infinite-scroll';
import { MediaGrid } from '../shared/media-grid';
import { PostCard } from '../shared/post-card';
import { Selection, SelectionBar } from '../shared/selection';
import { Thumb } from '../shared/thumb';

/** A category as an Instagram-like profile: highlights (subcategories), tag filters and a grid. */
@Component({
  selector: 'app-profile',
  imports: [RouterLink, Thumb, MediaGrid, InfiniteScroll, SelectionBar, PostCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (profile(); as p) {
      <header class="head">
        <div class="avatar">
          @if (p.category.cover) {
            <app-thumb [media]="p.category.cover" size="small" />
          }
        </div>
        <div>
          <span class="hud accent">Album /</span>
          <h1>{{ p.category.name }}</h1>
          <p class="stats">
            <span><strong>{{ p.category.photos }}</strong> photos</span>
            <span><strong>{{ p.category.videos }}</strong> videos</span>
            <span><strong>{{ p.category.subcategories }}</strong> highlights</span>
          </p>
        </div>
      </header>

      <div class="highlights">
        <a class="hl" [routerLink]="[]" [queryParams]="{ sub: null }" queryParamsHandling="merge" [class.active]="!sub()">
          <div class="ring all">All</div>
          <span>All</span>
        </a>
        @for (s of p.subcategories; track s.name ?? '') {
          <a class="hl" [routerLink]="[]" [queryParams]="{ sub: s.name ?? noSub }" queryParamsHandling="merge" [class.active]="sub() === (s.name ?? noSub)">
            <div class="ring">
              @if (s.cover) {
                <app-thumb [media]="s.cover" size="small" />
              }
            </div>
            <span>{{ s.name ?? 'No subcategory' }}</span>
            <small class="muted">{{ s.count }}</small>
          </a>
        }
      </div>

      <div class="chips">
        <button type="button" class="chip" [class.active]="isUntagged()" title="No tags, people or characters yet" (click)="toggleUntagged()">
          Untagged
        </button>
        <button type="button" class="chip" [class.active]="only() === 'duplicates'" title="Files with the same content: the original and its copies" (click)="toggleOnly('duplicates')">
          Duplicates
        </button>
        <button type="button" class="chip" [class.active]="only() === 'similar'" title="The same photo saved twice: the best version and the similar ones (recompressed, smaller or with other light)" (click)="toggleOnly('similar')">
          Similar
        </button>
        @for (t of p.tags; track t.name) {
          <button type="button" class="chip" [class.active]="activeTags().includes(t.name)" (click)="toggleTag(t.name)">
            #{{ t.name }} <small class="muted">{{ t.count }}</small>
          </button>
        }
      </div>
      <div class="chips">
        <button type="button" class="chip" [class.active]="isUnknown()" title="No people or characters yet" (click)="toggleUnknown()">
          Unknown
        </button>
        @for (person of p.people; track person.name) {
          <button type="button" class="chip person" [class.active]="activePerson() === person.name" (click)="togglePerson(person.name)">
            {{ person.name }} <small class="muted">{{ person.count }}</small>
          </button>
        }
        @for (c of p.characters ?? []; track c.name) {
          <button type="button" class="chip character" [class.active]="activeCharacter() === c.name" (click)="toggleCharacter(c.name)">
            🎭 {{ c.name }} <small class="muted">{{ c.count }}</small>
          </button>
        }
      </div>

      <div class="view-bar">
        @if (!feedView()) {
          <app-selection-bar [selection]="selection" [items]="list.items()" [selectable]="selectable()" (changed)="reload()" />
        }
        <span class="grow"></span>
        <div class="toggle" role="group" aria-label="View">
          <button type="button" class="btn" [class.primary]="!feedView()" (click)="setView(false)" title="Grid">▦ Grid</button>
          <button type="button" class="btn" [class.primary]="feedView()" (click)="setView(true)" title="Feed with quick classification">☰ Feed</button>
        </div>
      </div>
      @if (feedView()) {
        <div class="feed">
          @for (m of list.items(); track m.id; let i = $index) {
            <app-post-card [media]="m" (open)="open(i)" (changed)="list.replace($event)" />
          }
        </div>
      } @else {
        <app-media-grid
          [items]="list.items()"
          [selectedIds]="selection.ids()"
          [selecting]="selection.active()"
          (open)="open($event)"
          (toggle)="selection.toggle($event)"
        />
      }
      @if (list.loading()) {
        <p class="loading">Loading…</p>
      } @else if (!list.items().length) {
        <p class="empty">No items match these filters.</p>
      }
      <div class="sentinel" appInfiniteScroll (reached)="list.loadMore()"></div>
    } @else if (notFound()) {
      <p class="empty">This album does not exist.</p>
    } @else {
      <p class="loading">Loading…</p>
    }
  `,
  styleUrl: './profile.scss',
})
export class Profile {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly viewer = inject(ViewerService);

  /** Route params bound with withComponentInputBinding(). */
  readonly name = input.required<string>();
  readonly sub = input<string | undefined>();
  readonly tags = input<string | undefined>();
  readonly person = input<string | undefined>();
  readonly character = input<string | undefined>();
  /** 'duplicates' or 'similar': only copies, or only worse versions of another photo. */
  readonly only = input<string | undefined>();

  /** 'true': only files without any name, or without people and characters. */
  readonly untagged = input<string | undefined>();
  readonly unknown = input<string | undefined>();
  readonly isUntagged = computed(() => this.untagged() === 'true');
  readonly isUnknown = computed(() => this.unknown() === 'true');

  readonly noSub = NO_SUBCATEGORY;
  /** Grid or feed (posts with quick classification); remembered in this tab. */
  readonly feedView = signal(sessionStorage.getItem('profileView') === 'feed');

  setView(feed: boolean): void {
    this.feedView.set(feed);
    sessionStorage.setItem('profileView', feed ? 'feed' : 'grid');
    if (feed) this.selection.clear();
  }
  readonly notFound = signal(false);
  readonly activeTags = computed(() => splitNames(this.tags()));
  readonly activePerson = computed(() => this.person() ?? null);
  readonly activeCharacter = computed(() => this.character() ?? null);

  readonly profile = toSignal(
    toObservable(this.name).pipe(
      switchMap((name) =>
        this.api.category(name).pipe(
          catchError(() => {
            this.notFound.set(true);
            return of(undefined);
          }),
        ),
      ),
    ),
  );

  readonly list = new PagedList<Media>((cursor) =>
    this.api.media(
      {
        category: this.name(),
        sub: this.sub(),
        tags: this.activeTags(),
        person: this.activePerson() ? [this.activePerson()!] : [],
        character: this.activeCharacter() ? [this.activeCharacter()!] : [],
        untagged: this.isUntagged() || undefined,
        unknown: this.isUnknown() || undefined,
        duplicates: this.only() === 'duplicates' || undefined,
        similar: this.only() === 'similar' || undefined,
        withOriginals: !!this.only() || undefined,
      },
      cursor,
    ),
  );

  readonly selection = new Selection();
  /** "Select all" never takes the originals or best versions: it is used to delete the others. */
  readonly selectable = computed(() => {
    const only = this.only();
    return this.list.items().filter((m) => (only === 'duplicates' ? m.duplicate : only === 'similar' ? m.similar : true));
  });

  constructor() {
    effect(() => {
      // Re-run when any filter changes.
      this.name();
      this.sub();
      this.tags();
      this.person();
      this.character();
      this.only();
      this.isUntagged();
      this.isUnknown();
      untracked(() => {
        this.list.reset();
        this.list.loadMore();
      });
    });
    effect(() => this.viewer.updateItems(this.list.items()));
  }

  toggleTag(tag: string): void {
    const set = new Set(this.activeTags());
    if (set.has(tag)) set.delete(tag);
    else set.add(tag);
    void this.router.navigate([], { queryParams: { tags: joinNames([...set]) || null, untagged: null }, queryParamsHandling: 'merge' });
  }

  togglePerson(person: string): void {
    void this.router.navigate([], {
      queryParams: { person: this.activePerson() === person ? null : person, untagged: null, unknown: null },
      queryParamsHandling: 'merge',
    });
  }

  toggleCharacter(character: string): void {
    void this.router.navigate([], {
      queryParams: { character: this.activeCharacter() === character ? null : character, untagged: null, unknown: null },
      queryParamsHandling: 'merge',
    });
  }

  /** Untagged files carry no names, so the name filters are cleared. The feed, to classify them. */
  toggleUntagged(): void {
    const on = !this.isUntagged();
    if (on) this.setView(true);
    void this.router.navigate([], {
      queryParams: on ? { untagged: 'true', tags: null, person: null, character: null } : { untagged: null },
      queryParamsHandling: 'merge',
    });
  }

  toggleUnknown(): void {
    const on = !this.isUnknown();
    if (on) this.setView(true);
    void this.router.navigate([], {
      queryParams: on ? { unknown: 'true', person: null, character: null } : { unknown: null },
      queryParamsHandling: 'merge',
    });
  }

  toggleOnly(only: 'duplicates' | 'similar'): void {
    const on = this.only() !== only;
    // The grid, to select them and delete them.
    if (on) this.setView(false);
    void this.router.navigate([], { queryParams: { only: on ? only : null }, queryParamsHandling: 'merge' });
  }

  reload(): void {
    this.list.reset();
    this.list.loadMore();
  }

  open(index: number): void {
    this.viewer.open(this.list.items(), index, () => this.list.loadMore());
  }
}
