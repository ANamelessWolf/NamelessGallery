import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-pair',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="card" (ngSubmit)="submit()">
      <h1>NamelessGallery</h1>
      <p class="muted">Pair this browser with the server. Use the <code>PAIRING_SECRET</code> from the server's <code>.env</code>.</p>
      <label>
        Pairing secret
        <input type="password" name="secret" [(ngModel)]="secret" required autocomplete="current-password" />
      </label>
      <label>
        Device name
        <input name="name" [(ngModel)]="name" required />
      </label>
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
      <button class="btn primary" type="submit" [disabled]="busy()">{{ busy() ? 'Pairing…' : 'Pair' }}</button>
    </form>
  `,
  styles: `
    :host { display: grid; place-items: center; min-height: 100vh; padding: 16px; }
    form { width: min(420px, 100%); display: grid; gap: 14px; }
  `,
})
export class Pair {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  secret = '';
  name = `Browser (${navigator.platform || 'web'})`;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.pair(this.secret, this.name);
      await this.router.navigateByUrl('/');
    } catch (err: unknown) {
      const status = (err as { status?: number }).status;
      this.error.set(status === 401 ? 'Wrong pairing secret.' : status === 429 ? 'Too many attempts, wait a minute.' : 'Could not reach the server.');
    } finally {
      this.busy.set(false);
    }
  }
}
