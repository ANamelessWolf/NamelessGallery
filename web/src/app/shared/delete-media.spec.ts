import { Plan, PlanItem } from '../core/models';
import { deleteConfirmation } from './delete-media';

const item = (name: string, skipped: string | null = null): PlanItem => ({
  mediaId: name,
  name,
  type: 'image',
  from: { root: 'Main', path: `Trips/${name}` },
  to: skipped ? null : { root: 'Main', path: `_Trash/Trips/${name}` },
  metadata: null,
  skipped,
  warnings: [],
});
const plan = (items: PlanItem[], writable = true): Plan => ({
  kind: 'delete',
  summary: '',
  writable,
  items,
  counts: { total: items.length, moves: 0, metadata: 0, skipped: 0 },
  warnings: [],
});

describe('deleteConfirmation', () => {
  it('names the file and the trash folder', () => {
    const c = deleteConfirmation(plan([item('a.jpg')]));
    expect(c.canDelete).toBe(true);
    expect(c.message).toContain('Delete "a.jpg"?');
    expect(c.message).toContain('"_Trash"');
  });

  it('counts files and skipped ones', () => {
    const c = deleteConfirmation(plan([item('a.jpg'), item('b.jpg'), item('c.jpg', 'Already in the trash')]));
    expect(c.message).toContain('Delete 2 files?');
    expect(c.message).toContain('1 file(s) will be skipped');
  });

  it('refuses in read-only mode or when nothing can be deleted', () => {
    expect(deleteConfirmation(plan([item('a.jpg')], false)).canDelete).toBe(false);
    expect(deleteConfirmation(plan([item('a.jpg', 'File is missing from disk')])).message).toBe('File is missing from disk');
  });
});
