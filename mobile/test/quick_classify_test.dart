import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/core/quick_classify.dart';

MediaItem media({String? category = 'Camera', String? sub, String? primary, List<String> tags = const [], List<String> people = const [], List<String> characters = const [], bool favorite = false}) =>
    MediaItem.fromJson({
      'id': '1',
      'type': 'image',
      'root': 'Main',
      'path': 'x.jpg',
      'name': 'x.jpg',
      'category': category,
      'subcategory': sub,
      'primaryTag': primary,
      'tags': tags,
      'people': people,
      'characters': characters,
      'favorite': favorite,
      'thumbs': {'small': '', 'medium': '', 'large': ''},
      'fileUrl': '',
    });

final suggestions = FolderSuggestions.fromJson({
  'subcategories': [
    {'name': 'Conciertos', 'count': 9},
  ],
  'primaryTags': [
    {'name': 'Corona Capital 2023', 'count': 5},
  ],
  'people': [
    {'name': 'Ana', 'count': 3},
  ],
  'characters': [
    {'name': 'Asuka Langley', 'count': 4},
  ],
  'tags': [
    {'name': 'Night', 'count': 2},
  ],
});

void main() {
  String show(QuickAction a) => '${a.kind.name}:${a.name}';

  test('moves: subcategories at the category root, primary tags inside a subcategory', () {
    expect(moveActions(media(), suggestions).map(show), ['subcategory:Conciertos']);
    expect(moveActions(media(sub: 'Conciertos'), suggestions).map(show), ['primaryTag:Corona Capital 2023']);
    expect(moveActions(media(category: null), suggestions), isEmpty);
  });

  test('selected: the names the file has, without the primary tag', () {
    final m = media(sub: 'C', primary: 'Corona', tags: ['Corona', 'Night'], people: ['Ana'], characters: ['Asuka']);
    expect(selectedActions(m).map(show), ['tag:Night', 'person:Ana', 'character:Asuka']);
  });

  test('search: existing names only, prefix and folder first, without names the file has', () {
    final TagLists library = (
      topics: [NameCount('Anime', 50), NameCount('Night', 2), NameCount('Banana', 9)],
      people: [NameCount('Ana', 3), NameCount('Hannah', 0)],
      characters: [NameCount('Asuka Langley', 4)],
    );
    final m = media(sub: 'Conciertos', tags: ['Night']);
    expect(searchNames('an', m, suggestions, library).map(show), [
      'person:Ana', // prefix, used in the folder
      'tag:Anime', // prefix
      'character:Asuka Langley', // contains ("Langley"), used in the folder
      'tag:Banana', // contains, more used
      'person:Hannah',
    ]);
    expect(searchNames('night', m, suggestions, library), isEmpty);
    expect(searchNames('zzz', m, suggestions, library), isEmpty);
    expect(searchNames('  ', m, suggestions, library), isEmpty);
  });

  test('names under a post and their search links', () {
    final m = media(tags: ['cosplay'], people: ['Ana'], characters: ['Meme']);
    expect(nameLabels(m).map((n) => n.$3), ['#cosplay', '👤 Ana', '🎭 Meme']);
    expect(searchLink(QuickKind.tag, 'Rock & Roll'), '/results?tags=Rock+%26+Roll');
    expect(searchLink(QuickKind.person, 'Ana'), '/results?person=Ana');
    expect(searchLink(QuickKind.character, 'Meme'), '/results?character=Meme');
  });

  test('shortcuts toggle', () {
    expect(quickChanges(media(), const QuickAction(QuickKind.favorite)), {'favorite': true});
    expect(quickChanges(media(favorite: true), const QuickAction(QuickKind.favorite)), {'favorite': false});
    expect(quickChanges(media(), const QuickAction(QuickKind.subcategory, 'Conciertos')), {
      'placement': {'category': 'Camera', 'subcategory': 'Conciertos'},
    });
    const primary = QuickAction(QuickKind.primaryTag, 'Corona Capital 2023');
    expect(quickChanges(media(sub: 'Conciertos'), primary), {'primaryTag': 'Corona Capital 2023'});
    expect(quickChanges(media(sub: 'Conciertos', primary: 'corona capital 2023'), primary), {'primaryTag': null});
    expect(quickChanges(media(sub: 'C', people: ['ana']), const QuickAction(QuickKind.person, 'Ana')), {
      'removePeople': ['Ana'],
    });
    expect(quickChanges(media(sub: 'C'), const QuickAction(QuickKind.tag, 'Night')), {
      'addTags': ['Night'],
    });
    const asuka = QuickAction(QuickKind.character, 'Asuka Langley');
    expect(quickChanges(media(sub: 'C'), asuka), {
      'addCharacters': ['Asuka Langley'],
    });
    expect(quickChanges(media(sub: 'C', characters: ['asuka langley']), asuka), {
      'removeCharacters': ['Asuka Langley'],
    });
  });
}
