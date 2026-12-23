/// DTOs mirrored from the API (see docs/api.md).
library;

List<String> _strings(dynamic v) => (v as List<dynamic>? ?? const []).map((e) => e.toString()).toList();
double? _double(dynamic v) => v == null ? null : (v as num).toDouble();
int? _int(dynamic v) => v == null ? null : (v as num).toInt();

class MediaThumbs {
  MediaThumbs({required this.small, required this.medium, required this.large});
  factory MediaThumbs.fromJson(Map<String, dynamic> j) =>
      MediaThumbs(small: j['small'] as String, medium: j['medium'] as String, large: j['large'] as String);
  final String small;
  final String medium;
  final String large;
}

class MediaItem {
  MediaItem({
    required this.id,
    required this.type,
    required this.root,
    required this.path,
    required this.name,
    required this.category,
    required this.subcategory,
    required this.primaryTag,
    required this.tags,
    required this.people,
    this.characters = const [],
    required this.description,
    required this.favorite,
    required this.takenAt,
    required this.takenAtOffset,
    required this.lat,
    required this.lng,
    required this.placeName,
    required this.width,
    required this.height,
    required this.durationSec,
    required this.sizeBytes,
    required this.motionPhoto,
    required this.inbox,
    required this.thumbs,
    required this.fileUrl,
    required this.playbackUrl,
    this.motionUrl,
    this.windowsPath,
    this.duplicate = false,
    this.similar = false,
    this.hasCopies = false,
    this.hasSimilar = false,
  });

  factory MediaItem.fromJson(Map<String, dynamic> j) {
    final loc = j['location'] as Map<String, dynamic>?;
    return MediaItem(
      id: j['id'] as String,
      type: j['type'] as String,
      root: j['root'] as String,
      path: j['path'] as String,
      name: j['name'] as String,
      category: j['category'] as String?,
      subcategory: j['subcategory'] as String?,
      primaryTag: j['primaryTag'] as String?,
      tags: _strings(j['tags']),
      people: _strings(j['people']),
      characters: _strings(j['characters']),
      description: j['description'] as String?,
      favorite: j['favorite'] as bool? ?? false,
      takenAt: j['takenAt'] == null ? null : DateTime.parse(j['takenAt'] as String),
      takenAtOffset: j['takenAtOffset'] as String?,
      lat: _double(loc?['lat']),
      lng: _double(loc?['lng']),
      placeName: j['placeName'] as String?,
      width: _int(j['width']),
      height: _int(j['height']),
      durationSec: _double(j['durationSec']),
      sizeBytes: _int(j['sizeBytes']) ?? 0,
      motionPhoto: j['motionPhoto'] as bool? ?? false,
      inbox: j['inbox'] as bool? ?? false,
      thumbs: MediaThumbs.fromJson(j['thumbs'] as Map<String, dynamic>),
      fileUrl: j['fileUrl'] as String,
      playbackUrl: j['playbackUrl'] as String?,
      motionUrl: j['motionUrl'] as String?,
      windowsPath: j['windowsPath'] as String?,
      duplicate: j['duplicate'] as bool? ?? false,
      similar: j['similar'] as bool? ?? false,
      hasCopies: j['hasCopies'] as bool? ?? false,
      hasSimilar: j['hasSimilar'] as bool? ?? false,
    );
  }

  final String id;
  final String type;
  final String root;
  final String path;
  final String name;
  final String? category;
  final String? subcategory;
  final String? primaryTag;
  final List<String> tags;
  final List<String> people;

  /// Animated / fictional characters (lr:hierarchicalSubject "Characters|Name").
  final List<String> characters;
  final String? description;
  final bool favorite;
  final DateTime? takenAt;
  final String? takenAtOffset;
  final double? lat;
  final double? lng;
  final String? placeName;
  final int? width;
  final int? height;
  final double? durationSec;
  final int sizeBytes;
  final bool motionPhoto;
  final bool inbox;
  final MediaThumbs thumbs;
  final String fileUrl;

  /// Short video inside a motion photo; null for other files.
  final String? motionUrl;
  final String? playbackUrl;

  /// Full path on the PC; only in the details endpoint (`GET /media/:id`).
  final String? windowsPath;

  /// A copy of another file with the same content (the original is not marked).
  final bool duplicate;

  /// A worse version of another photo (recompressed, resized, other light).
  final bool similar;

  /// The original of other files with the same content.
  final bool hasCopies;

  /// The best version of other, similar photos.
  final bool hasSimilar;

  bool get isVideo => type == 'video';
  double get aspectRatio => (width != null && height != null && height! > 0) ? width! / height! : 1;

  /// Capture time shifted to the offset where it was taken (displayed as UTC).
  DateTime? get localTakenAt {
    final t = takenAt;
    if (t == null) return null;
    final m = RegExp(r'^([+-])(\d{2}):(\d{2})$').firstMatch(takenAtOffset ?? '');
    if (m == null) return t.toLocal();
    final minutes = (m.group(1) == '-' ? -1 : 1) * (int.parse(m.group(2)!) * 60 + int.parse(m.group(3)!));
    return t.toUtc().add(Duration(minutes: minutes));
  }
}

class PageResult<T> {
  PageResult(this.items, this.nextCursor, {this.seed});
  final List<T> items;
  final String? nextCursor;
  final String? seed;
}

class NameCount {
  NameCount(this.name, this.count);
  factory NameCount.fromJson(Map<String, dynamic> j) => NameCount(j['name'] as String, (j['count'] as num).toInt());
  final String name;
  final int count;
}

class CategorySummary {
  CategorySummary({
    required this.name,
    required this.count,
    required this.photos,
    required this.videos,
    required this.cover,
    required this.subcategories,
    this.latestAt,
    this.earliestAt,
    this.places = const [],
  });
  factory CategorySummary.fromJson(Map<String, dynamic> j) => CategorySummary(
    name: j['name'] as String,
    count: (j['count'] as num).toInt(),
    photos: (j['photos'] as num).toInt(),
    videos: (j['videos'] as num).toInt(),
    cover: j['cover'] == null ? null : MediaItem.fromJson(j['cover'] as Map<String, dynamic>),
    subcategories: (j['subcategories'] as num).toInt(),
    latestAt: j['latestAt'] == null ? null : DateTime.parse(j['latestAt'] as String),
    earliestAt: j['earliestAt'] == null ? null : DateTime.parse(j['earliestAt'] as String),
    places: (j['places'] as List<dynamic>? ?? const []).cast<String>(),
  );
  final String name;
  final int count;
  final int photos;
  final int videos;
  final MediaItem? cover;
  final int subcategories;

  /// Newest and oldest date taken: the album's date range.
  final DateTime? latestAt;
  final DateTime? earliestAt;

  /// Most frequent place names, up to three.
  final List<String> places;
}

class SubcategorySummary {
  SubcategorySummary({required this.name, required this.count, required this.cover});
  factory SubcategorySummary.fromJson(Map<String, dynamic> j) => SubcategorySummary(
    name: j['name'] as String?,
    count: (j['count'] as num).toInt(),
    cover: j['cover'] == null ? null : MediaItem.fromJson(j['cover'] as Map<String, dynamic>),
  );
  final String? name;
  final int count;
  final MediaItem? cover;
}

/// `GET /media/tags`: usage counts, most used first.
typedef TagLists = ({List<NameCount> topics, List<NameCount> people, List<NameCount> characters});

/// Tags, people and characters used in a category or one of its highlights, most used first.
class NameFilters {
  NameFilters({this.tags = const [], this.people = const [], this.characters = const []});
  factory NameFilters.fromJson(Map<String, dynamic> j) {
    List<NameCount> list(String key) =>
        ((j[key] as List<dynamic>?) ?? const []).map((e) => NameCount.fromJson(e as Map<String, dynamic>)).toList();
    return NameFilters(tags: list('tags'), people: list('people'), characters: list('characters'));
  }
  final List<NameCount> tags;
  final List<NameCount> people;
  final List<NameCount> characters;
}

/// Files tagged #NSFW or #Private are left out of every list unless their switch is on.
/// A file with both tags needs both switches.
class PrivacySettings {
  PrivacySettings({required this.showNsfw, required this.showPrivate});
  factory PrivacySettings.fromJson(Map<String, dynamic> j) =>
      PrivacySettings(showNsfw: j['showNsfw'] as bool? ?? false, showPrivate: j['showPrivate'] as bool? ?? false);
  final bool showNsfw;
  final bool showPrivate;
}

class CategoryProfile {
  CategoryProfile({
    required this.category,
    required this.subcategories,
    required this.tags,
    required this.people,
    this.characters = const [],
  });
  factory CategoryProfile.fromJson(Map<String, dynamic> j) => CategoryProfile(
    category: CategorySummary.fromJson(j['category'] as Map<String, dynamic>),
    subcategories: (j['subcategories'] as List<dynamic>)
        .map((e) => SubcategorySummary.fromJson(e as Map<String, dynamic>))
        .toList(),
    tags: (j['tags'] as List<dynamic>).map((e) => NameCount.fromJson(e as Map<String, dynamic>)).toList(),
    people: (j['people'] as List<dynamic>).map((e) => NameCount.fromJson(e as Map<String, dynamic>)).toList(),
    characters: ((j['characters'] as List<dynamic>?) ?? const [])
        .map((e) => NameCount.fromJson(e as Map<String, dynamic>))
        .toList(),
  );
  final CategorySummary category;
  final List<SubcategorySummary> subcategories;
  final List<NameCount> tags;
  final List<NameCount> people;
  final List<NameCount> characters;

  NameFilters get names => NameFilters(tags: tags, people: people, characters: characters);
}

class MapCluster {
  MapCluster({
    required this.lat,
    required this.lng,
    required this.count,
    required this.cover,
    required this.placeName,
    required this.bbox,
  });
  factory MapCluster.fromJson(Map<String, dynamic> j) => MapCluster(
    lat: (j['lat'] as num).toDouble(),
    lng: (j['lng'] as num).toDouble(),
    count: (j['count'] as num).toInt(),
    cover: MediaItem.fromJson(j['cover'] as Map<String, dynamic>),
    placeName: j['placeName'] as String?,
    bbox: (j['bbox'] as List<dynamic>).map((e) => (e as num).toDouble()).toList(),
  );
  final double lat;
  final double lng;
  final int count;
  final MediaItem cover;
  final String? placeName;

  /// [west, south, east, north]
  final List<double> bbox;
}

/// Filters for GET /api/media. Null / empty values are omitted.
/// A list of names in one query value, as the server reads it: separated by
/// commas, or by ";" (with one at the end) when a name has a comma in it,
/// e.g. "Alanis Montes, Sama;". Names never contain ";".
String joinNames(List<String> names) =>
    names.any((n) => n.contains(',')) ? '${names.join(';')};' : names.join(',');

/// What the settings screen shows of the server (GET /api/library/status).
class LibraryStatus {
  const LibraryStatus({
    required this.files,
    required this.readOnly,
    required this.pendingThumbs,
    this.lastScanAt,
    this.lastScanErrors = 0,
    this.scanning = false,
  });

  factory LibraryStatus.fromJson(Map<String, dynamic> j) {
    final counts = j['counts'] as Map<String, dynamic>? ?? const {};
    final last = j['lastScan'] as Map<String, dynamic>?;
    final scan = j['scan'] as Map<String, dynamic>?;
    return LibraryStatus(
      files: (counts['total'] as num?)?.toInt() ?? 0,
      readOnly: j['mediaMode'] != 'rw',
      pendingThumbs: (counts['pendingThumbs'] as num?)?.toInt() ?? 0,
      lastScanAt: last?['finishedAt'] == null ? null : DateTime.parse(last!['finishedAt'] as String),
      lastScanErrors: (last?['errors'] as List<dynamic>?)?.length ?? 0,
      scanning: const ['waiting', 'active', 'delayed'].contains(scan?['state']),
    );
  }

  final int files;
  final bool readOnly;
  final int pendingThumbs;
  final DateTime? lastScanAt;
  final int lastScanErrors;
  final bool scanning;
}

/// Counters of the search screen (GET /api/media/stats): files matching the
/// filters by kind (type and favorite left out), and the library's albums,
/// people and places.
class MediaStats {
  const MediaStats({
    required this.images,
    required this.videos,
    required this.favoriteImages,
    required this.favoriteVideos,
    required this.albums,
    required this.people,
    required this.places,
  });

  factory MediaStats.fromJson(Map<String, dynamic> j) {
    int n(String k) => (j[k] as num?)?.toInt() ?? 0;
    return MediaStats(
      images: n('images'),
      videos: n('videos'),
      favoriteImages: n('favoriteImages'),
      favoriteVideos: n('favoriteVideos'),
      albums: n('albums'),
      people: n('people'),
      places: n('places'),
    );
  }

  final int images;
  final int videos;
  final int favoriteImages;
  final int favoriteVideos;
  final int albums;
  final int people;
  final int places;

  /// Results for a type (null: both) and, when [favorite], favorites only.
  int countFor(String? type, {bool favorite = false}) => favorite
      ? (type == 'image' ? favoriteImages : type == 'video' ? favoriteVideos : favoriteImages + favoriteVideos)
      : (type == 'image' ? images : type == 'video' ? videos : images + videos);
}

class MediaFilters {
  const MediaFilters({
    this.category,
    this.sub,
    this.tags = const [],
    this.people = const [],
    this.characters = const [],
    this.q,
    this.from,
    this.to,
    this.type,
    this.favorite,
    this.untagged = false,
    this.duplicates = false,
    this.similar = false,
    this.unknown = false,
    this.anyTag = false,
    this.bbox,
  });

  /// Sentinel for files placed directly in a category.
  static const noSubcategory = '__none__';

  final String? category;
  final String? sub;
  final List<String> tags;
  final List<String> people;
  final List<String> characters;
  final String? q;
  final DateTime? from;
  final DateTime? to;
  final String? type;
  final bool? favorite;

  /// Only files without people, characters or tags (the primary tag does not count).
  final bool untagged;

  /// Only files with the same content as another: the originals and their copies.
  final bool duplicates;

  /// Only photos saved more than once: the best versions and the similar ones.
  final bool similar;

  /// Only files without people or characters (tags may be there).
  final bool unknown;

  /// Files with any of [tags] (OR) instead of all of them (AND).
  final bool anyTag;
  final List<double>? bbox;

  bool get isEmpty =>
      category == null &&
      sub == null &&
      tags.isEmpty &&
      people.isEmpty &&
      characters.isEmpty &&
      (q == null || q!.isEmpty) &&
      from == null &&
      to == null &&
      type == null &&
      favorite == null &&
      !untagged &&
      !duplicates &&
      !similar &&
      !unknown &&
      bbox == null;

  String _date(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Map<String, dynamic> toQuery() => {
    if (category != null) 'category': category,
    if (sub != null) 'sub': sub,
    if (tags.isNotEmpty) 'tags': joinNames(tags),
    if (tags.length > 1 && anyTag) 'tagMatch': 'any',
    if (people.isNotEmpty) 'person': joinNames(people),
    if (characters.isNotEmpty) 'character': joinNames(characters),
    if (q != null && q!.isNotEmpty) 'q': q,
    if (from != null) 'from': _date(from!),
    if (to != null) 'to': _date(to!),
    if (type != null) 'type': type,
    if (favorite != null) 'favorite': favorite.toString(),
    if (untagged) 'untagged': 'true',
    if (duplicates) 'duplicates': 'true',
    if (similar) 'similar': 'true',
    if (duplicates || similar) 'withOriginals': 'true',
    if (unknown) 'unknown': 'true',
    if (bbox != null) 'bbox': bbox!.join(','),
  };

  MediaFilters copyWith({
    String? category,
    String? sub,
    List<String>? tags,
    List<String>? people,
    List<String>? characters,
    String? q,
    DateTime? from,
    DateTime? to,
    String? type,
    bool? favorite,
    bool? untagged,
    bool clearSub = false,
  }) => MediaFilters(
    category: category ?? this.category,
    sub: clearSub ? null : (sub ?? this.sub),
    tags: tags ?? this.tags,
    people: people ?? this.people,
    characters: characters ?? this.characters,
    q: q ?? this.q,
    from: from ?? this.from,
    to: to ?? this.to,
    type: type ?? this.type,
    favorite: favorite ?? this.favorite,
    untagged: untagged ?? this.untagged,
    duplicates: duplicates,
    similar: similar,
    unknown: unknown,
    anyTag: anyTag,
    bbox: bbox,
  );
}
