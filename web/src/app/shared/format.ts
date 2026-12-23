import { Pipe, PipeTransform } from '@angular/core';

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * A date range in short form, as album cards show it: "5 Oct 2026",
 * "12 – 28 Oct 2026", "Aug – Oct 2026" or "Dec 2024 – Mar 2025". Days in UTC,
 * so the same album reads the same everywhere.
 */
export function formatDateRange(from: string | null, to: string | null): string {
  const a = from ? new Date(from) : null;
  const b = to ? new Date(to) : null;
  if (!a && !b) return '';
  const start = a ?? b!;
  const end = b ?? a!;
  const part = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();
  if (sameMonth && start.getUTCDate() === end.getUTCDate()) return part(end, { day: 'numeric', month: 'short', year: 'numeric' });
  if (sameMonth) return `${start.getUTCDate()} – ${part(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (sameYear) return `${part(start, { month: 'short' })} – ${part(end, { month: 'short', year: 'numeric' })}`;
  return `${part(start, { month: 'short', year: 'numeric' })} – ${part(end, { month: 'short', year: 'numeric' })}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

/**
 * Formats a capture date in the time zone where it was taken (offset stored
 * by the backend), falling back to the browser's zone.
 */
export function formatTakenAt(iso: string | null, offset: string | null, withTime = true): string {
  if (!iso) return '';
  const date = new Date(iso);
  let display = date;
  let timeZone: string | undefined;
  if (offset) {
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
    if (m) {
      const minutes = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
      display = new Date(date.getTime() + minutes * 60_000);
      timeZone = 'UTC';
    }
  }
  return display.toLocaleString(undefined, {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatDuration(value);
  }
}

@Pipe({ name: 'bytes' })
export class BytesPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatBytes(value);
  }
}

@Pipe({ name: 'takenAt' })
export class TakenAtPipe implements PipeTransform {
  transform(iso: string | null, offset: string | null = null, withTime = true): string {
    return formatTakenAt(iso, offset, withTime);
  }
}
