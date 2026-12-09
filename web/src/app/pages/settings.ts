import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Device, LibraryStatus, UserSettings } from '../core/models';

/** Payload of the QR code the Android app scans: server URL + device token. */
export function pairingUri(server: string, token: string): string {
  return `namelessgallery://pair?server=${encodeURIComponent(server)}&token=${encodeURIComponent(token)}`;
}

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1\])$/i;

/**
 * Server URL for the pairing QR: the page's own origin, unless it was opened
 * through localhost (useless on a phone); then the first configured PUBLIC_URLS.
 */
export function defaultServerUrl(origin: string, publicUrls: readonly string[]): string {
  return isLoopback(origin) && publicUrls.length ? publicUrls[0] : origin;
}

export function isLoopback(origin: string): boolean {
  return LOOPBACK.test(new URL(origin).hostname);
}

@Component({
  selector: 'app-settings',
  imports: [FormsModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class Settings {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly settings = signal<UserSettings | null>(null);
  readonly devices = signal<Device[]>([]);
  readonly status = signal<LibraryStatus | null>(null);
  readonly qr = signal<{ dataUrl: string; uri: string; server: string; token: string; name: string } | null>(null);
  readonly saved = signal(false);
  readonly serverUrl = signal(location.origin);
  /** Suggestions for the server URL field: the configured URLs plus this page's origin. */
  readonly openedOnLoopback = isLoopback(location.origin);
  readonly serverUrls = computed(() => [...new Set([...(this.status()?.publicUrls ?? []), location.origin])]);
  newDeviceName = 'Android';

  constructor() {
    this.api.settings().subscribe((s) => this.settings.set(s));
    this.loadDevices();
    this.api.status().subscribe((s) => {
      this.status.set(s);
      this.serverUrl.set(defaultServerUrl(location.origin, s.publicUrls ?? []));
    });
  }

  loadDevices(): void {
    this.api.devices().subscribe((d) => this.devices.set(d));
  }

  save(): void {
    const s = this.settings();
    if (!s) return;
    this.api.updateSettings({ feedMode: s.feedMode, feedWeights: s.feedWeights }).subscribe((next) => {
      this.settings.set(next);
      this.saved.set(true);
      setTimeout(() => this.saved.set(false), 2000);
    });
  }

  /** The #NSFW / #Private switches are saved right away (the app and other devices share them). */
  setPrivacy(update: Pick<Partial<UserSettings>, 'showNsfw' | 'showPrivate'>): void {
    this.api.updateSettings(update).subscribe((next) => this.settings.set(next));
  }

  patch(update: Partial<UserSettings>): void {
    const s = this.settings();
    if (s) this.settings.set({ ...s, ...update });
  }

  setWeight(key: 'recent' | 'year' | 'older', value: number): void {
    const s = this.settings();
    if (s) this.settings.set({ ...s, feedWeights: { ...s.feedWeights, [key]: Number(value) } });
  }

  addDevice(): void {
    this.api.createDevice(this.newDeviceName).subscribe(async ({ token, device }) => {
      const server = this.serverUrl().trim().replace(/\/+$/, '');
      const uri = pairingUri(server, token);
      const dataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 280 });
      this.qr.set({ dataUrl, uri, server, token, name: device.name });
      this.loadDevices();
    });
  }

  revoke(device: Device): void {
    if (!confirm(`Revoke "${device.name}"? It will need to pair again.`)) return;
    this.api.revokeDevice(device.id).subscribe(() => this.loadDevices());
  }

  rescan(force: boolean): void {
    this.api.sync(force).subscribe();
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    location.href = '/pair';
  }
}
