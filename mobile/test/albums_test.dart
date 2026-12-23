import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/albums.dart';
import 'package:nameless_gallery/core/models.dart';

CategorySummary album(String name, int count, String? latest, [List<String> places = const []]) => CategorySummary(
  name: name,
  count: count,
  photos: count,
  videos: 0,
  cover: null,
  subcategories: 0,
  latestAt: latest == null ? null : DateTime.parse(latest),
  places: places,
);

void main() {
  final list = [album('Viajes', 5, '2025-01-01T00:00:00Z', ['Oaxaca']), album('anime', 9, '2026-01-01T00:00:00Z'), album('Memes', 1, null)];

  test('albums are ordered by last update, name or size', () {
    expect(arrangeAlbums(list, '', AlbumSort.updated).map((a) => a.name), ['anime', 'Viajes', 'Memes']);
    expect(arrangeAlbums(list, '', AlbumSort.name).map((a) => a.name), ['anime', 'Memes', 'Viajes']);
    expect(arrangeAlbums(list, '', AlbumSort.size).map((a) => a.name), ['anime', 'Viajes', 'Memes']);
  });

  test('albums are filtered by name or place, any case', () {
    expect(arrangeAlbums(list, 'oax', AlbumSort.name).map((a) => a.name), ['Viajes']);
    expect(arrangeAlbums(list, 'MEM', AlbumSort.name).map((a) => a.name), ['Memes']);
  });

  test('date ranges are shortened like on the web', () {
    DateTime d(String s) => DateTime.parse(s);
    expect(formatDateRange(d('2026-10-05T10:00:00Z'), d('2026-10-05T18:00:00Z')), '5 Oct 2026');
    expect(formatDateRange(d('2026-10-12T10:00:00Z'), d('2026-10-28T10:00:00Z')), '12 – 28 Oct 2026');
    expect(formatDateRange(d('2026-08-02T10:00:00Z'), d('2026-10-28T10:00:00Z')), 'Aug – Oct 2026');
    expect(formatDateRange(d('2024-12-30T10:00:00Z'), d('2025-03-02T10:00:00Z')), 'Dec 2024 – Mar 2025');
    expect(formatDateRange(null, null), '');
  });
}
