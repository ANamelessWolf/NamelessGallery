import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface PairedDevice {
  id: string;
  name: string;
}

/**
 * The browser pairs once with the server's pairing secret. The server answers
 * with an HttpOnly cookie, so <img> and <video> requests are authenticated too.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly device = signal<PairedDevice | null>(null);
  private checked = false;

  async isPaired(): Promise<boolean> {
    if (this.device()) return true;
    if (this.checked) return false;
    try {
      this.device.set(await firstValueFrom(this.http.get<PairedDevice>('/api/auth/me')));
    } catch {
      this.device.set(null);
    }
    this.checked = true;
    return this.device() != null;
  }

  async pair(secret: string, name: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<{ token: string; device: PairedDevice }>('/api/auth/pair', { secret, name, cookie: true }),
    );
    this.device.set(res.device);
    this.checked = true;
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {}));
    this.markUnpaired();
  }

  markUnpaired(): void {
    this.device.set(null);
    this.checked = true;
  }
}
