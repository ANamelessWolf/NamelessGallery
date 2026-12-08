import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { interval, startWith, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { LibraryStatus } from '../core/models';
import { Viewer } from '../shared/viewer';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Viewer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="top">
      <a routerLink="/" class="brand">NamelessGallery</a>
      <nav>
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Feed</a>
        <a routerLink="/profiles" routerLinkActive="active">Profiles</a>
        <a routerLink="/search" routerLinkActive="active">Search</a>
        <a routerLink="/map" routerLinkActive="active">Map</a>
        <a routerLink="/organize" routerLinkActive="active">Organize</a>
        <a routerLink="/settings" routerLinkActive="active">Settings</a>
      </nav>
      <div class="actions">
        @if (status(); as s) {
          @if (s.mediaMode === 'ro') {
            <span class="tag" title="The library is mounted read-only">Read-only</span>
          }
          @if (s.counts.pendingThumbs) {
            <span class="muted small">{{ s.counts.pendingThumbs }} thumbnails pending</span>
          }
        }
        <button type="button" class="btn" (click)="sync()" [disabled]="syncing()" title="Scan the folders for changes">
          {{ syncing() ? 'Syncing…' : 'Sync' }}
        </button>
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
    <app-viewer />
  `,
  styles: `
    .top { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 24px; padding: 10px 20px; background: var(--surface); border-bottom: 1px solid var(--border); }
    .brand { font-weight: 700; font-size: 1.15rem; letter-spacing: -.02em; }
    nav { display: flex; gap: 4px; flex: 1; overflow-x: auto; }
    nav a { padding: 6px 12px; border-radius: 8px; color: var(--muted); white-space: nowrap; }
    nav a.active, nav a:hover { color: var(--text); background: var(--surface-2); }
    .actions { display: flex; align-items: center; gap: 10px; }
    main { max-width: 1600px; margin: 0 auto; padding: 16px; }
    @media (max-width: 700px) { .top { flex-wrap: wrap; gap: 8px; } .brand { flex: 1; } nav { order: 3; flex-basis: 100%; } main { padding: 8px 2px; } }
  `,
})
export class Shell {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  readonly status = signal<LibraryStatus | null>(null);
  readonly syncing = signal(false);

  constructor() {
    const sub = interval(15_000)
      .pipe(
        startWith(0),
        switchMap(() => this.api.status()),
      )
      .subscribe({
        next: (s) => {
          this.status.set(s);
          this.syncing.set(['waiting', 'active', 'delayed'].includes(s.scan?.state ?? ''));
        },
        error: () => undefined,
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  sync(): void {
    this.syncing.set(true);
    this.api.sync().subscribe({ error: () => this.syncing.set(false) });
  }
}
