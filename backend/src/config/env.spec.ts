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

  it('parses public urls without trailing slashes', () => {
    expect(loadConfig(base).publicUrls).toEqual([]);
    const config = loadConfig({ ...base, PUBLIC_URLS: 'http://192.168.1.10:3080/, http://100.64.0.1:3080' });
    expect(config.publicUrls).toEqual(['http://192.168.1.10:3080', 'http://100.64.0.1:3080']);
  });

  it('parses host paths and drops empty ones', () => {
    const config = loadConfig({ ...base, MEDIA_HOST_PATHS: 'Main=C:\\Users\\me\\OneDrive\\Imágenes\\|Secondary=|Videos=D:\\Videos' });
    expect(config.hostPaths).toEqual({ Main: 'C:\\Users\\me\\OneDrive\\Imágenes', Videos: 'D:\\Videos' });
    expect(loadConfig(base).hostPaths).toEqual({});
  });

  it('only accepts ro or rw', () => {
    expect(() => loadConfig({ ...base, MEDIA_MODE: 'write' })).toThrow();
  });
});
