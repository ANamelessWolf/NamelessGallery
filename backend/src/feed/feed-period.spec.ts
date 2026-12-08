import { localDate, periodFilter, weekDayCodes } from './feed-period.js';

describe('feed periods', () => {
  it('reads the local date in a time zone', () => {
    // 2026-12-08 03:00 UTC is still Monday Dec 7 in Mexico City (UTC-6).
    const now = Date.UTC(2026, 11, 8, 3, 0);
    expect(localDate(now, 'America/Mexico_City')).toEqual({ year: 2026, month: 12, day: 7, weekday: 1 });
    expect(localDate(now, 'UTC')).toEqual({ year: 2026, month: 12, day: 8, weekday: 2 });
  });

  it('lists the days of the week, Monday first, across the year end', () => {
    expect(weekDayCodes({ year: 2026, month: 12, day: 10, weekday: 4 })).toEqual([1207, 1208, 1209, 1210, 1211, 1212, 1213]);
    expect(weekDayCodes({ year: 2026, month: 12, day: 31, weekday: 4 })).toEqual([1228, 1229, 1230, 1231, 101, 102, 103]);
    expect(weekDayCodes({ year: 2027, month: 3, day: 1, weekday: 1 })).toEqual([301, 302, 303, 304, 305, 306, 307]);
  });

  it('builds month and year filters on the local date', () => {
    const now = Date.UTC(2026, 11, 8, 12);
    expect(periodFilter('month', now, 'UTC').$expr).toEqual({
      $eq: [{ $month: { date: '$takenAt', timezone: { $ifNull: ['$takenAtOffset', 'UTC'] } } }, 12],
    });
    expect(JSON.stringify(periodFilter('year', now, 'UTC').$expr)).toContain('2026');
    expect(periodFilter('week', now, 'UTC').takenAt).toEqual({ $ne: null });
  });
});
