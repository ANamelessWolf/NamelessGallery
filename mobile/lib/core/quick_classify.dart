/// Quick classification from the feed: one tap, no preview (every change is
/// still an operation that can be undone in the web app's History).
library;

import 'models.dart';

class FolderSuggestions {
  FolderSuggestions({
    required this.subcategories,
    required this.primaryTags,
    required this.people,
    this.characters = const [],
    required this.tags,
  });
  factory FolderSuggestions.fromJson(Map<String, dynamic> j) {
    List<NameCount> list(String k) =>
        (j[k] as List<dynamic>? ?? const []).map((e) => NameCount.fromJson(e as Map<String, dynamic>)).toList();
    return FolderSuggestions(
      subcategories: list('subcategories'),
      primaryTags: list('primaryTags'),
      people: list('people'),
      characters: list('characters'),
      tags: list('tags'),
    );
  }
  static final empty = FolderSuggestions(subcategories: [], primaryTags: [], people: [], tags: []);

  /// Category root: subcategories (move).
  final List<NameCount> subcategories;

  /// Subcategory: third-level folders (move).
  final List<NameCount> primaryTags;

  /// Subcategory: people used there (metadata).
  final List<NameCount> people;

  /// Subcategory: characters used there (metadata).
  final List<NameCount> characters;

  /// Subcategory: secondary tags used there (metadata).
  final List<NameCount> tags;

  bool get isEmpty => subcategories.isEmpty && primaryTags.isEmpty && people.isEmpty && characters.isEmpty && tags.isEmpty;
}

enum QuickKind { favorite, subcategory, primaryTag, person, character, tag }

/// One shortcut on a post.
class QuickAction {
  const QuickAction(this.kind, [this.name = '']);
  final QuickKind kind;
  final String name;
}

bool _has(List<String> list, String name) => list.any((v) => v.toLowerCase() == name.toLowerCase());

/// Whether a shortcut is "on" for this file (tapping it again undoes it).
bool isActive(MediaItem m, QuickAction a) => switch (a.kind) {
  QuickKind.favorite => m.favorite,
  QuickKind.subcategory => (m.subcategory ?? '').toLowerCase() == a.name.toLowerCase(),
  QuickKind.primaryTag => (m.primaryTag ?? '').toLowerCase() == a.name.toLowerCase(),
  QuickKind.person => _has(m.people, a.name),
  QuickKind.character => _has(m.characters, a.name),
  QuickKind.tag => _has(m.tags, a.name),
};

/// The `changes` for `PATCH /media/bulk`. Toggles: an active shortcut is undone.
/// Moves follow the server's folder rules (category/subcategory/primary tag).
Map<String, dynamic> quickChanges(MediaItem m, QuickAction a) {
  final on = isActive(m, a);
  return switch (a.kind) {
    QuickKind.favorite => {'favorite': !on},
    QuickKind.subcategory => {
      'placement': {'category': m.category, 'subcategory': on ? null : a.name},
    },
    QuickKind.primaryTag => {'primaryTag': on ? null : a.name},
    QuickKind.person => on ? {'removePeople': [a.name]} : {'addPeople': [a.name]},
    QuickKind.character => on ? {'removeCharacters': [a.name]} : {'addCharacters': [a.name]},
    QuickKind.tag => on ? {'removeTags': [a.name]} : {'addTags': [a.name]},
  };
}

/// The names a file has, as active shortcuts (tapping one removes it). The
/// primary tag is left out: its folder chip (a move) stands for it.
List<QuickAction> selectedActions(MediaItem m) {
  final primary = m.primaryTag?.toLowerCase();
  return [
    for (final t in m.tags)
      if (t.toLowerCase() != primary) QuickAction(QuickKind.tag, t),
    for (final p in m.people) QuickAction(QuickKind.person, p),
    for (final c in m.characters) QuickAction(QuickKind.character, c),
  ];
}

/// Folder moves offered for a file: subcategories at the category root,
/// primary tags (third-level folders) inside a subcategory. None outside a category.
List<QuickAction> moveActions(MediaItem m, FolderSuggestions s) {
  if (m.category == null) return const [];
  if (m.subcategory == null) {
    return [for (final sc in s.subcategories) QuickAction(QuickKind.subcategory, sc.name)];
  }
  return [for (final p in s.primaryTags) QuickAction(QuickKind.primaryTag, p.name)];
}

/// Names matching [query] that the file does not have yet, for the quick-edit
/// search box: tags, people and characters of the whole [library]. Names that
/// start with the query come first, then those used in the file's folder
/// ([folder]), then the most used. Only existing names: new ones are added in Edit.
List<QuickAction> searchNames(String query, MediaItem m, FolderSuggestions folder, TagLists library, {int limit = 8}) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return const [];
  final have = {...m.tags, ...m.people, ...m.characters}.map((v) => v.toLowerCase()).toSet();
  final inFolder = {
    for (final n in [...folder.people, ...folder.characters, ...folder.tags]) n.name.toLowerCase(),
  };
  final found = <String, (QuickAction, int)>{};
  void add(QuickKind kind, List<NameCount> names) {
    for (final n in names) {
      final key = n.name.toLowerCase();
      if (!key.contains(q) || have.contains(key) || found.containsKey(key)) continue;
      found[key] = (QuickAction(kind, n.name), n.count);
    }
  }

  // A name has one kind; if the lists disagree, people win, then characters.
  add(QuickKind.person, [...folder.people, ...library.people]);
  add(QuickKind.character, [...folder.characters, ...library.characters]);
  add(QuickKind.tag, [...folder.tags, ...library.topics]);
  final list = found.entries.toList()
    ..sort((a, b) {
      int rank(MapEntry<String, (QuickAction, int)> e) => (e.key.startsWith(q) ? 0 : 2) + (inFolder.contains(e.key) ? 0 : 1);
      final byRank = rank(a).compareTo(rank(b));
      if (byRank != 0) return byRank;
      final byCount = b.value.$2.compareTo(a.value.$2);
      return byCount != 0 ? byCount : a.key.compareTo(b.key);
    });
  return [for (final e in list.take(limit)) e.value.$1];
}

/// The names under a post, tags first: "#tag", "👤 person", "🎭 character".
List<(QuickKind, String, String)> nameLabels(MediaItem m) => [
  for (final t in m.tags) (QuickKind.tag, t, '#$t'),
  for (final p in m.people) (QuickKind.person, p, '👤 $p'),
  for (final c in m.characters) (QuickKind.character, c, '🎭 $c'),
];

/// Search results for one name (pushed over the current screen, with a back button).
String searchLink(QuickKind kind, String name) {
  final param = switch (kind) {
    QuickKind.person => 'person',
    QuickKind.character => 'character',
    _ => 'tags',
  };
  return '/results?$param=${Uri.encodeQueryComponent(name)}';
}
