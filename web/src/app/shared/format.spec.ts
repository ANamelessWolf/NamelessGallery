import { formatBytes, formatDateRange, formatDuration, formatTakenAt } from './format';
import { toParams } from '../core/api.service';
import { defaultServerUrl, pairingUri } from '../pages/settings';

describe('format helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(3)).toBe('0:03');
    expect(formatDuration(62)).toBe('1:02');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatDuration(null)).toBe('');
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('shows the capture time in its own offset', () => {
    const text = formatTakenAt('2025-11-02T20:15:01.000Z', '-06:00');
    expect(text).toContain('2025');
    expect(text).toMatch(/2:15|14:15/);
  });
});

describe('toParams', () => {
  it('skips empty values and joins arrays', () => {
    const p = toParams({ a: 'x', b: '', c: null, d: ['t1', 't2'], e: [], f: 0 });
    expect(p.toString()).toBe('a=x&d=t1,t2&f=0');
  });
});

describe('pairingUri', () => {
  it('encodes server and token', () => {
    expect(pairingUri('http://192.168.1.5:3000', 'a b')).toBe(
      'namelessgallery://pair?server=http%3A%2F%2F192.168.1.5%3A3000&token=a%20b',
    );
  });
});

describe('defaultServerUrl', () => {
  const urls = ['http://192.168.1.235:3080', 'http://100.64.0.1:3080'];

  it('replaces localhost with the first public url', () => {
    expect(defaultServerUrl('http://localhost:3080', urls)).toBe(urls[0]);
    expect(defaultServerUrl('http://127.0.0.1:3080', urls)).toBe(urls[0]);
    expect(defaultServerUrl('http://[::1]:3080', urls)).toBe(urls[0]);
  });

  it('keeps a reachable origin and falls back without public urls', () => {
    expect(defaultServerUrl('http://100.64.0.1:3080', urls)).toBe('http://100.64.0.1:3080');
    expect(defaultServerUrl('http://localhost:3080', [])).toBe('http://localhost:3080');
  });
});

import { boundsToBbox } from '../pages/map';

describe('boundsToBbox', () => {
  it('wraps longitudes and clamps latitudes', () => {
    expect(boundsToBbox(-100, -10, -90, 10)).toBe('-100,-10,-90,10');
    expect(boundsToBbox(170, -95, 200, 95)).toBe('170,-90,-160,90');
    expect(boundsToBbox(-400, -20, 400, 20)).toBe('-180,-20,180,20');
  });
});

describe('formatDateRange', () => {
  it('shortens what both ends share', () => {
    expect(formatDateRange('2026-10-05T10:00:00Z', '2026-10-05T18:00:00Z')).toBe('5 Oct 2026');
    expect(formatDateRange('2026-10-12T10:00:00Z', '2026-10-28T10:00:00Z')).toBe('12 – 28 Oct 2026');
    expect(formatDateRange('2026-08-02T10:00:00Z', '2026-10-28T10:00:00Z')).toBe('Aug – Oct 2026');
    expect(formatDateRange('2024-12-30T10:00:00Z', '2025-03-02T10:00:00Z')).toBe('Dec 2024 – Mar 2025');
  });

  it('works with one end or none', () => {
    expect(formatDateRange(null, '2026-10-05T10:00:00Z')).toBe('5 Oct 2026');
    expect(formatDateRange(null, null)).toBe('');
  });
});
