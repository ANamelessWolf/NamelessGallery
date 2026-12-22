import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/widgets/who_filter_picker.dart';

void main() {
  final TagLists names = (
    topics: [NameCount('Beach', 40), NameCount('Sunset', 12), NameCount('Anime', 3), NameCount('Unused', 0)],
    people: [NameCount('Ana', 9), NameCount('Luis', 0)],
    characters: [NameCount('Asuka Langley', 20), NameCount('Rei', 0)],
  );

  test('people filter lists used people and characters, most used first', () {
    final entries = whoEntries(names);
    expect(entries.map((e) => e.name), ['Asuka Langley', 'Ana']);
    expect(entries.first.character, isTrue);
    expect(whoEntries(names, query: 'an', exclude: {'ana'}).map((e) => e.name), ['Asuka Langley']);
  });

  test('search suggestions put names starting with the query first and skip filters', () {
    final s = searchSuggestions(names, 'an', const MediaFilters());
    expect(s.map((e) => e.name), ['Ana', 'Anime', 'Asuka Langley']);
    expect(s.first.kind, SuggestionKind.person);
    expect(searchSuggestions(names, 'an', const MediaFilters(people: ['ANA'])).map((e) => e.name), ['Anime', 'Asuka Langley']);
    expect(searchSuggestions(names, ' ', const MediaFilters()), isEmpty);
    expect(searchSuggestions(names, 'unused', const MediaFilters()), isEmpty);
  });

  test('name lists use ";" when a name has a comma', () {
    expect(joinNames(['Ana', 'Luis']), 'Ana,Luis');
    expect(joinNames(['Miguel Angel Alanis Montes, Sama']), 'Miguel Angel Alanis Montes, Sama;');
    expect(const MediaFilters(people: ['Ana', 'Montes, Sama']).toQuery()['person'], 'Ana;Montes, Sama;');
  });
}
