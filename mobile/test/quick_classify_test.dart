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
  test('category root offers subcategories only; subfolders offer primary tags, people and tags', () {
    expect(quickActions(media(), suggestions).map((a) => '${a.kind.name}:${a.name}'), ['subcategory:Conciertos']);
    expect(quickActions(media(sub: 'Conciertos'), suggestions).map((a) => '${a.kind.name}:${a.name}'), [
      'primaryTag:Corona Capital 2023',
      'person:Ana',
      'character:Asuka Langley',
      'tag:Night',
    ]);
    expect(quickActions(media(category: null), suggestions), isEmpty);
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
