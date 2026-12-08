import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { Thumb } from '../shared/thumb';

/** Every category is shown as an "account". */
@Component({
  selector: 'app-profiles',
  imports: [RouterLink, Thumb],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Profiles</h1>
    @if (categories(); as list) {
      <div class="list">
        @for (c of list; track c.name) {
          <a class="profile card" [routerLink]="['/p', c.name]">
            <div class="avatar">
              @if (c.cover) {
                <app-thumb [media]="c.cover" size="small" />
              }
            </div>
            <div>
              <strong>{{ c.name }}</strong>
              <p class="muted small">
                {{ c.photos }} photos · {{ c.videos }} videos · {{ c.subcategories }} highlights
              </p>
            </div>
          </a>
        } @empty {
          <p class="empty">No categories yet. Create folders inside the library (e.g. <code>Viajes\\Oaxaca 2025</code>) and press Sync.</p>
        }
      </div>
    } @else {
      <p class="loading">Loading…</p>
    }
  `,
  styles: `
    .list { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
    .profile { display: flex; align-items: center; gap: 14px; }
    .profile:hover { border-color: var(--accent); }
    .avatar { width: 72px; height: 72px; border-radius: 50%; overflow: hidden; flex: none; background: var(--surface-2); border: 2px solid var(--accent); }
    .avatar app-thumb { width: 100%; height: 100%; }
    p { margin: 4px 0 0; }
  `,
})
export class Profiles {
  readonly categories = toSignal(inject(ApiService).categories());
}
