import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/media_events.dart';

import 'quick_classify_test.dart' show media;

void main() {
  test('a new subcategory or category is a folder change, a primary tag is not', () {
    final before = media(category: 'Anime', sub: 'Evangelion');
    expect(MediaChange(before, media(category: 'Anime', sub: 'Full Metal Alchemist')).changedFolder, isTrue);
    expect(MediaChange(before, media(category: 'Viajes', sub: 'Evangelion')).changedFolder, isTrue);
    expect(MediaChange(before, media(category: 'anime', sub: 'evangelion')).changedFolder, isFalse);
    expect(MediaChange(before, media(category: 'Anime', sub: 'Evangelion', primary: 'Asuka')).changedFolder, isFalse);
  });

  test('lists the names a file gained', () {
    final before = media(sub: 'Trips', people: ['Ana'], tags: ['Night']);
    final after = media(sub: 'Trips', people: ['ana', 'Luis'], characters: ['Edward Elric'], tags: []);
    final change = MediaChange(before, after);
    expect(change.addedPeople, ['Luis']);
    expect(change.addedCharacters, ['Edward Elric']);
    expect(change.addedTags, isEmpty);
  });
}
