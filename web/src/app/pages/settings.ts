import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Device, LibraryStatus, UserSettings } from '../core/models';

/** Payload of the QR code the Android app scans: server URL + device token. */
export function pairingUri(server: string, token: string): string {
  return `namelessgallery://pair?server=${encodeURIComponent(server)}&token=${encodeURIComponent(token)}`;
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
  newDeviceName = 'Android';
  serverUrl = location.origin;

  constructor() {
    this.api.settings().subscribe((s) => this.settings.set(s));
    this.loadDevices();
    this.api.status().subscribe((s) => this.status.set(s));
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
      const server = this.serverUrl.replace(/\/+$/, '');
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
