import type { QueryFilter } from 'mongoose';
import type { Media } from '../database/schemas/media.schema.js';

/**
 * Feed periods, by the local capture date of each photo:
 * - week:  the days of the current week (Monday to Sunday), in any year
 * - month: the current month, in any year
 * - year:  the current year
 */
export const FEED_PERIODS = ['week', 'month', 'year'] as const;
export type FeedPeriod = (typeof FEED_PERIODS)[number];

export interface LocalDate {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
  /** 1 = Monday ... 7 = Sunday */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** The calendar date of an instant in a time zone. */
export function localDate(now: number, timeZone: string): LocalDate {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), weekday: WEEKDAYS[parts.weekday] };
}

/** month * 100 + day of each day of the week containing `date` (Monday first). Crosses month and year ends. */
export function weekDayCodes(date: LocalDate): number[] {
  const monday = Date.UTC(date.year, date.month - 1, date.day - (date.weekday - 1));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday + i * 86_400_000);
    return (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  });
}

/** MongoDB filter for a period. Photos without a date never match. */
export function periodFilter(period: FeedPeriod, now: number, timeZone: string): QueryFilter<Media> {
  const today = localDate(now, timeZone);
  // Each photo is judged by its own wall time: its stored offset, else the server time zone.
  const at = { date: '$takenAt', timezone: { $ifNull: ['$takenAtOffset', timeZone] } };
  const expr =
    period === 'week'
      ? { $in: [{ $add: [{ $multiply: [{ $month: at }, 100] }, { $dayOfMonth: at }] }, weekDayCodes(today)] }
      : period === 'month'
        ? { $eq: [{ $month: at }, today.month] }
        : { $eq: [{ $year: at }, today.year] };
  return { takenAt: { $ne: null }, $expr: expr };
}
