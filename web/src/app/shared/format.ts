import { Pipe, PipeTransform } from '@angular/core';

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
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
