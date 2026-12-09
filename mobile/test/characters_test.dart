import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/characters.dart';

void main() {
  final catalog = [
    Character.fromJson({
      'key': 'asuka langley souryuu',
      'name': 'Asuka Langley Souryuu',
      'count': 4,
      'anilistId': 1,
      'nativeName': '惣流・アスカ・ラングレー',
      'series': ['Neon Genesis Evangelion'],
      'imageUrl': '/api/characters/asuka/image?v=1',
    }),
    Character.fromJson({'key': 'alebrije', 'name': 'Alebrije', 'count': 1}),
  ];

  test('filters the catalog by name, native name and series', () {
    expect(filterCharacters(catalog, '').length, 2);
    expect(filterCharacters(catalog, 'asuka').single.name, 'Asuka Langley Souryuu');
    expect(filterCharacters(catalog, 'アスカ').single.anilistId, 1);
    expect(filterCharacters(catalog, 'evangelion').single.series, ['Neon Genesis Evangelion']);
    expect(filterCharacters(catalog, '', exclude: {'alebrije'}).single.name, 'Asuka Langley Souryuu');
  });

  test('parses AniList results', () {
    final r = AnilistResult.fromJson({
      'id': 2,
      'name': 'Rei Ayanami',
      'nativeName': null,
      'series': ['Neon Genesis Evangelion'],
      'imageUrl': 'https://s4.anilist.co/file/r.jpg',
      'inCatalog': null,
      'favourites': 10,
    });
    expect((r.id, r.name, r.inCatalog), (2, 'Rei Ayanami', null));
  });
}
