import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { EMPTY, catchError, interval, startWith, switchMap } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { LibraryStatus } from '../core/models';
import { BrandMark } from '../shared/brand-mark';
import { Viewer } from '../shared/viewer';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Viewer, BrandMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="top">
      <a routerLink="/" class="brand" aria-label="NamelessGallery home"><app-brand-mark /></a>
      <div class="system">
        <span class="hud">Archive system</span>
        <span class="hud">Photo library</span>
      </div>
      <nav>
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Feed</a>
        <a routerLink="/profiles" routerLinkActive="active">Albums</a>
        <a routerLink="/search" routerLinkActive="active">Search</a>
        <a routerLink="/map" routerLinkActive="active">Map</a>
        <a routerLink="/organize" routerLinkActive="active">Organize</a>
        <a routerLink="/settings" routerLinkActive="active">Settings</a>
      </nav>
      <div class="actions">
        <span class="hud state" [class.off]="!online()" [title]="online() ? 'The server answers' : 'The server does not answer'">
          <span class="dot" [class.off]="!online()" [class.busy]="online() && syncing()"></span>
          {{ !online() ? 'Offline' : syncing() ? 'Scanning' : 'Online' }}
        </span>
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
        <span class="stripes" aria-hidden="true"></span>
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
    <app-viewer />
  `,
  styles: `
    .top { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 20px; padding: 10px 20px; background: color-mix(in srgb, var(--surface) 92%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); }
    .brand { display: flex; }
    .system { display: grid; padding-left: 16px; border-left: 1px solid var(--border); line-height: 1.35; }
    .system .hud { font-size: .7rem; }
    nav { display: flex; gap: 2px; flex: 1; overflow-x: auto; }
    nav a { position: relative; padding: 8px 12px; color: var(--muted); white-space: nowrap; font-family: var(--font-title); font-size: 1.02rem; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; transition: color .15s; }
    nav a:hover { color: var(--text); }
    nav a.active { color: var(--accent); }
    nav a.active::after { content: ''; position: absolute; left: 12px; right: 12px; bottom: 0; height: 3px; background: var(--accent); }
    .actions { display: flex; align-items: center; gap: 12px; }
    .state { display: inline-flex; align-items: center; gap: 6px; color: var(--ok); }
    .state.off { color: var(--danger); }
    main { max-width: 1600px; margin: 0 auto; padding: 16px; }
    @media (max-width: 1100px) { .system, .stripes { display: none; } }
    @media (max-width: 700px) { .top { flex-wrap: wrap; gap: 8px; padding: 8px 12px; } .brand { flex: 1; } nav { order: 3; flex-basis: 100%; } main { padding: 8px 2px; } }
  `,
})
export class Shell {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  readonly status = signal<LibraryStatus | null>(null);
  readonly syncing = signal(false);
  /** Last status request answered. */
  readonly online = signal(true);

  constructor() {
    const sub = interval(15_000)
      .pipe(
        startWith(0),
        // One failed request marks the server offline; the next one may bring it back.
        switchMap(() =>
          this.api.status().pipe(
            catchError(() => {
              this.online.set(false);
              return EMPTY;
            }),
          ),
        ),
      )
      .subscribe({
        next: (s) => {
          this.status.set(s);
          this.online.set(true);
          this.syncing.set(['waiting', 'active', 'delayed'].includes(s.scan?.state ?? ''));
        },
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  sync(): void {
    this.syncing.set(true);
    this.api.sync().subscribe({ error: () => this.syncing.set(false) });
  }
}
