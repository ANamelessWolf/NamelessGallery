import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exists, safeCopy, safeMove, uniquePath } from './safe-fs.js';

describe('safe-fs', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ng-safe-fs-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('adds a suffix instead of overwriting', async () => {
    await writeFile(join(dir, 'a.jpg'), 'one');
    await writeFile(join(dir, 'a (2).jpg'), 'two');
    expect(await uniquePath(join(dir, 'a.jpg'))).toBe(join(dir, 'a (3).jpg'));
    expect(await uniquePath(join(dir, 'b.jpg'))).toBe(join(dir, 'b.jpg'));
  });

  it('moves a file into a new folder without touching an existing one', async () => {
    await writeFile(join(dir, 'src.jpg'), 'new');
    await writeFile(join(dir, 'dst.jpg'), 'existing');
    const result = await safeMove(join(dir, 'src.jpg'), join(dir, 'dst.jpg'));
    expect(result.to).toBe(join(dir, 'dst (2).jpg'));
    expect(await readFile(join(dir, 'dst.jpg'), 'utf8')).toBe('existing');
    expect(await readFile(result.to, 'utf8')).toBe('new');
    expect(await exists(join(dir, 'src.jpg'))).toBe(false);
  });

  it('verifies the hash of a copy', async () => {
    await writeFile(join(dir, 'src.jpg'), 'data');
    await expect(safeCopy(join(dir, 'src.jpg'), join(dir, 'out.jpg'), 'sha256:wrong')).rejects.toThrow(/Hash mismatch/);
    expect(await exists(join(dir, 'out.jpg'))).toBe(false);
    expect(await exists(join(dir, 'src.jpg'))).toBe(true);
  });
});
