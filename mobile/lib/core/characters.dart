/// Characters catalog and AniList lookup (`/api/characters`).
library;

List<String> _strings(Object? v) => (v as List<dynamic>? ?? const []).map((e) => '$e').toList();

/// A character of the catalog.
class Character {
  Character({
    required this.key,
    required this.name,
    required this.count,
    this.anilistId,
    this.nativeName,
    this.series = const [],
    this.imageUrl,
  });
  factory Character.fromJson(Map<String, dynamic> j) => Character(
    key: j['key'] as String,
    name: j['name'] as String,
    count: (j['count'] as num?)?.toInt() ?? 0,
    anilistId: (j['anilistId'] as num?)?.toInt(),
    nativeName: j['nativeName'] as String?,
    series: _strings(j['series']),
    imageUrl: j['imageUrl'] as String?,
  );
  final String key;
  final String name;
  final int count;
  final int? anilistId;
  final String? nativeName;
  final List<String> series;

  /// Saved picture, relative to the server.
  final String? imageUrl;
}

/// An AniList search result.
class AnilistResult {
  AnilistResult({
    required this.id,
    required this.name,
    this.nativeName,
    this.series = const [],
    this.imageUrl,
    this.inCatalog,
  });
  factory AnilistResult.fromJson(Map<String, dynamic> j) => AnilistResult(
    id: (j['id'] as num).toInt(),
    name: j['name'] as String,
    nativeName: j['nativeName'] as String?,
    series: _strings(j['series']),
    imageUrl: j['imageUrl'] as String?,
    inCatalog: j['inCatalog'] as String?,
  );
  final int id;
  final String name;
  final String? nativeName;
  final List<String> series;

  /// AniList's CDN (absolute URL).
  final String? imageUrl;

  /// Name in the catalog when it is already one of yours.
  final String? inCatalog;
}

/// Catalog entries matching [query] (name, native name or series), without [exclude].
List<Character> filterCharacters(List<Character> all, String query, {Set<String> exclude = const {}}) {
  final q = query.trim().toLowerCase();
  final skip = exclude.map((e) => e.toLowerCase()).toSet();
  return all.where((c) {
    if (skip.contains(c.name.toLowerCase())) return false;
    if (q.isEmpty) return true;
    return c.name.toLowerCase().contains(q) ||
        (c.nativeName ?? '').toLowerCase().contains(q) ||
        c.series.any((s) => s.toLowerCase().contains(q));
  }).toList();
}
