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

/// Shortcuts offered for a file: subcategories at the category root; primary
/// tags, people, characters and secondary tags inside a subcategory. Nothing outside a category.
List<QuickAction> quickActions(MediaItem m, FolderSuggestions s) {
  if (m.category == null) return const [];
  if (m.subcategory == null) {
    return [for (final sc in s.subcategories) QuickAction(QuickKind.subcategory, sc.name)];
  }
  return [
    for (final p in s.primaryTags) QuickAction(QuickKind.primaryTag, p.name),
    for (final p in s.people) QuickAction(QuickKind.person, p.name),
    for (final c in s.characters) QuickAction(QuickKind.character, c.name),
    for (final t in s.tags) QuickAction(QuickKind.tag, t.name),
  ];
}
