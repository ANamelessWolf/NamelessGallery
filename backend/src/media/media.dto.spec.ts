import { hostPath } from './media.dto.js';

describe('hostPath', () => {
  it('joins Windows roots with backslashes', () => {
    expect(hostPath('C:\\Users\\me\\OneDrive\\Imágenes', 'Camera/Trips/IMG 1.jpg')).toBe(
      'C:\\Users\\me\\OneDrive\\Imágenes\\Camera\\Trips\\IMG 1.jpg',
    );
  });

  it('keeps posix roots and returns null without a root', () => {
    expect(hostPath('/srv/photos', 'a/b.jpg')).toBe('/srv/photos/a/b.jpg');
    expect(hostPath(undefined, 'a/b.jpg')).toBeNull();
  });
});
