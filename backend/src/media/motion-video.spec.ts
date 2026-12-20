import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MotionVideoService } from './motion-video.service.js';

describe('MotionVideoService', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ng-test-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const service = (tags: Record<string, unknown>) => {
    const extractBinaryTag = vi.fn(async (tag: string, _src: string, out: string) => writeFile(out, tag));
    const s = new MotionVideoService({ exiftool: { readRaw: async () => tags, extractBinaryTag } } as never);
    Object.assign(s, { dir });
    return { s, extractBinaryTag };
  };

  it('extracts the clip once, also for requests at the same time', async () => {
    const { s, extractBinaryTag } = service({ EmbeddedVideoFile: '(Binary data)' });
    const [a, b] = await Promise.all([s.extract('a.jpg', 'sha256:aa'), s.extract('a.jpg', 'sha256:aa')]);
    expect(a).toBe(b);
    expect(await s.extract('a.jpg', 'sha256:aa')).toBe(a);
    expect(extractBinaryTag).toHaveBeenCalledTimes(1);
    expect(await readFile(a!, 'utf8')).toBe('EmbeddedVideoFile');
  });

  it("uses Google's clip, and gives null when there is none", async () => {
    const google = await service({ MotionPhotoVideo: '(Binary data)' }).s.extract('b.jpg', 'sha256:bb');
    expect(await readFile(google!, 'utf8')).toBe('MotionPhotoVideo');
    expect(await service({}).s.extract('c.jpg', 'sha256:cc')).toBeNull();
  });
});
