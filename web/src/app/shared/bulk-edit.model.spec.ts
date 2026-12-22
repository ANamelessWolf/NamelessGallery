import { describe, expect, it } from 'vitest';
import { browserOffset, buildChanges, emptyBulkForm, parseLatLng, splitList } from './bulk-edit.model';
import { describeMetadata } from './plan-view';

describe('bulk edit form', () => {
  it('needs at least one change', () => {
    expect(buildChanges(emptyBulkForm('+00:00')).errors).toEqual(['Nothing to change']);
  });

  it('builds tag, placement and favorite changes', () => {
    const form = { ...emptyBulkForm('+00:00'), addTags: 'beach, sunset ,', favorite: 'yes' as const, move: true, category: 'Viajes', subcategory: '' };
    expect(buildChanges(form)).toEqual({
      changes: { addTags: ['beach', 'sunset'], favorite: true, placement: { category: 'Viajes', subcategory: null } },
      errors: [],
    });
  });

  it('moves into an existing or a new collection, or out of one', () => {
    const empty = emptyBulkForm('+00:00');
    expect(buildChanges({ ...empty, collection: 'c:Corona Capital' }).changes).toEqual({ primaryTag: 'Corona Capital' });
    expect(buildChanges({ ...empty, collection: 'new', collectionValue: ' Cusco ' }).changes).toEqual({ primaryTag: 'Cusco' });
    expect(buildChanges({ ...empty, collection: 'new' }).errors).toEqual(['Pick or type the tag that names the collection']);
    expect(buildChanges({ ...empty, collection: 'clear' }).changes).toEqual({ primaryTag: null });
    const moved = { ...empty, move: true, category: 'Travel', subcategory: '', collection: 'new', collectionValue: 'Cusco' };
    expect(buildChanges(moved).errors).toEqual(['A collection needs a category and a subcategory']);
  });

  it('moves to the unsorted folder with an empty category', () => {
    const form = { ...emptyBulkForm('+00:00'), move: true };
    expect(buildChanges(form).changes.placement).toEqual({ category: null, subcategory: null });
  });

  it('validates dates and shifts', () => {
    const set = { ...emptyBulkForm('-06:00'), date: 'set' as const, dateLocal: '2025-11-02T14:15' };
    expect(buildChanges(set).changes.takenAt).toEqual({ local: '2025-11-02T14:15', offset: '-06:00' });
    const shift = { ...emptyBulkForm('+00:00'), date: 'shift' as const, shiftHours: -1, shiftMinutes: 30 };
    expect(buildChanges(shift).changes.shiftMinutes).toBe(-30);
    expect(buildChanges({ ...emptyBulkForm('+00:00'), date: 'set' as const }).errors).toEqual(['Pick a date and time']);
  });

  it('parses and clears locations', () => {
    expect(parseLatLng('19.4326, -99.1332')).toEqual({ lat: 19.4326, lng: -99.1332 });
    expect(parseLatLng('91, 0')).toBeNull();
    expect(buildChanges({ ...emptyBulkForm('+00:00'), location: 'clear' as const }).changes.location).toBeNull();
  });

  it('rejects semicolons in tags', () => {
    expect(buildChanges({ ...emptyBulkForm('+00:00'), addTags: 'a;b' }).errors).toContain('Tags cannot contain ";"');
    expect(splitList(' a , ,b')).toEqual(['a', 'b']);
  });

  it('formats the browser offset', () => {
    expect(browserOffset()).toMatch(/^[+-]\d{2}:\d{2}$/);
  });
});

describe('describeMetadata', () => {
  it('summarizes changes', () => {
    expect(
      describeMetadata({
        before: { tags: ['Beach'], people: [], rating: 0 },
        after: { tags: ['Beach', 'Sunset'], people: ['Ana'], rating: 5 },
      }),
    ).toBe('+tags Sunset · +people Ana · favorite');
    expect(describeMetadata({ before: { location: { lat: 1, lng: 2 } }, after: { location: null } })).toBe('no location');
  });
});
