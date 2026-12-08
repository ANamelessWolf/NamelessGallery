import { loadConfig } from './env.js';

describe('loadConfig', () => {
  const base = { PAIRING_SECRET: 'a-long-secret' };

  it('parses roots and defaults', () => {
    const config = loadConfig({ ...base, MEDIA_ROOTS: 'Main=/media/Main, Videos=/media/Videos' });
    expect(config.roots).toEqual({ Main: '/media/Main', Videos: '/media/Videos' });
    expect(config.mediaMode).toBe('ro');
    expect(config.inboxFolders).toEqual(['Camera Roll']);
  });

  it('requires a pairing secret and a declared library root', () => {
    expect(() => loadConfig({})).toThrow(/PAIRING_SECRET/);
    expect(() => loadConfig({ ...base, LIBRARY_ROOT: 'Nope' })).toThrow(/LIBRARY_ROOT/);
  });

  it('only accepts ro or rw', () => {
    expect(() => loadConfig({ ...base, MEDIA_MODE: 'write' })).toThrow();
  });
});
