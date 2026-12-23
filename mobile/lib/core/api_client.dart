import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import 'characters.dart';
import 'media_events.dart';
import 'models.dart';
import 'organize.dart';
import 'people.dart';
import 'quick_classify.dart';
import 'session.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode});
  final String message;
  final int? statusCode;
  bool get unauthorized => statusCode == 401;
  @override
  String toString() => message;
}

/// Thin client for the NamelessGallery API. Uses the session's server and token.
class ApiClient {
  ApiClient(this.session, {Dio? dio}) : _dio = dio ?? Dio() {
    _dio.options
      ..connectTimeout = const Duration(seconds: 8)
      ..receiveTimeout = const Duration(seconds: 30);
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          options.baseUrl = '${session.server ?? ''}/api';
          options.headers.addAll(session.authHeaders);
          handler.next(options);
        },
      ),
    );
  }

  final Session session;
  final Dio _dio;

  /// Called when the server rejects the token (device revoked).
  void Function()? onUnauthorized;

  Future<T> _call<T>(Future<Response<dynamic>> Function() request, T Function(dynamic data) parse) async {
    try {
      final res = await request();
      return parse(res.data);
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      if (status == 401) onUnauthorized?.call();
      final data = e.response?.data;
      final message = data is Map && data['message'] != null
          ? (data['message'] is List ? (data['message'] as List).join(', ') : data['message'].toString())
          : switch (e.type) {
              DioExceptionType.connectionTimeout || DioExceptionType.connectionError => 'Cannot reach the server',
              DioExceptionType.receiveTimeout => 'The server took too long to answer',
              _ => e.message ?? 'Request failed',
            };
      throw ApiException(message, statusCode: status);
    }
  }

  static PageResult<MediaItem> _page(dynamic data) {
    final j = data as Map<String, dynamic>;
    return PageResult(
      (j['items'] as List<dynamic>).map((e) => MediaItem.fromJson(e as Map<String, dynamic>)).toList(),
      j['nextCursor'] as String?,
      seed: j['seed'] as String?,
    );
  }

  /// Switches to another saved address of the server and reloads the open screens.
  Future<void> useServer(String url) async {
    await session.use(url);
    reloadScreens();
  }

  /// Pairs with the server's pairing secret (manual setup) and returns the device token.
  Future<String> pair(String server, String secret, String deviceName) async {
    try {
      final res = await _direct().post<Map<String, dynamic>>(
        '$server/api/auth/pair',
        data: {'secret': secret, 'name': deviceName},
        options: Options(sendTimeout: const Duration(seconds: 8), receiveTimeout: const Duration(seconds: 8)),
      );
      return res.data!['token'] as String;
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      throw ApiException(
        status == 401
            ? 'Wrong pairing secret'
            : status == 429
            ? 'Too many attempts, wait a minute'
            : 'Cannot reach the server',
        statusCode: status,
      );
    }
  }

  /// Checks a server + token pair before saving it.
  Future<String> verify(String server, String token) async {
    try {
      final res = await _direct().get<dynamic>(
        '$server/api/auth/me',
        options: Options(headers: {'Authorization': 'Bearer $token'}, receiveTimeout: const Duration(seconds: 8)),
      );
      if (res.data case {'name': final String name}) return name;
      throw ApiException('This address is not a NamelessGallery server', statusCode: res.statusCode);
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      throw ApiException(switch (status) {
        null => 'Cannot reach the server',
        401 => 'This device token is not valid',
        _ => 'The server answered with an error ($status)',
      }, statusCode: status);
    }
  }

  /// For a server that is not the session's one (yet).
  static Dio _direct() => Dio(BaseOptions(connectTimeout: const Duration(seconds: 8)));

  /// `period`: 'week' / 'month' (any year) or 'year' (this year); null = everything.
  Future<PageResult<MediaItem>> feed({String? seed, String? cursor, String? period, int limit = 24}) => _call(
    () => _dio.get('/feed', queryParameters: {'seed': ?seed, 'cursor': ?cursor, 'period': ?period, 'limit': limit}),
    _page,
  );

  Future<List<CategorySummary>> categories() => _call(
    () => _dio.get('/categories'),
    (d) => (d as List<dynamic>).map((e) => CategorySummary.fromJson(e as Map<String, dynamic>)).toList(),
  );

  final Map<String, Future<FolderSuggestions>> _suggestions = {};

  /// Names added to files of a folder in this session, newest first. They are
  /// offered right away, even when the server's top list leaves them out.
  final Map<String, ({List<String> people, List<String> characters, List<String> tags})> _recent = {};

  /// Bumped when suggestions may have changed (after an edit); posts reload theirs.
  final suggestionsVersion = ValueNotifier<int>(0);

  static String _folderKey(String? category, String? sub) => '$category|${sub ?? ''}';

  /// Shortcuts for files in `category` (sub null) or `category/sub`. Cached for the session.
  Future<FolderSuggestions> suggestions(String category, String? sub) {
    final key = _folderKey(category, sub);
    return _suggestions[key] ??= _call(
      () => _dio.get('/categories/${Uri.encodeComponent(category)}/suggestions', queryParameters: {'sub': ?sub}),
      (d) => _withRecent(key, sub, FolderSuggestions.fromJson(d as Map<String, dynamic>)),
    ).catchError((Object e) {
      _suggestions.remove(key);
      throw e;
    });
  }

  /// New suggestions next time (after pull to refresh).
  void clearSuggestions() {
    _suggestions.clear();
    _names = null;
  }

  Future<TagLists>? _names;

  /// Every tag, person and character (catalog entries without files too), for
  /// the quick-edit search box. Cached until the next edit or refresh.
  Future<TagLists> nameIndex() => _names ??= () async {
    final results = await Future.wait([tags(), people(), characters()]);
    final files = results[0] as TagLists;
    List<NameCount> withCatalog(List<NameCount> list, Iterable<String> catalog) {
      final have = list.map((n) => n.name.toLowerCase()).toSet();
      return [...list, for (final name in catalog) if (have.add(name.toLowerCase())) NameCount(name, 0)];
    }

    return (
      topics: files.topics,
      people: withCatalog(files.people, (results[1] as List<Person>).map((p) => p.name)),
      characters: withCatalog(files.characters, (results[2] as List<Character>).map((c) => c.name)),
    );
  }().catchError((Object e) {
    _names = null;
    throw e;
  });

  /// Call after a file was edited and fetched again: remembers the names it
  /// gained for its folder's suggestions, refreshes the folders involved and
  /// tells open lists (see media_events.dart).
  void mediaEdited(MediaItem before, MediaItem after) {
    final change = MediaChange(before, after);
    if (after.category != null && after.subcategory != null) {
      final key = _folderKey(after.category, after.subcategory);
      final old = _recent[key] ?? (people: <String>[], characters: <String>[], tags: <String>[]);
      _recent[key] = (
        people: _front(change.addedPeople, old.people),
        characters: _front(change.addedCharacters, old.characters),
        tags: _front(change.addedTags, old.tags),
      );
    }
    for (final key in {
      _folderKey(before.category, before.subcategory),
      _folderKey(after.category, after.subcategory),
      _folderKey(before.category, null),
      _folderKey(after.category, null),
    }) {
      _suggestions.remove(key);
    }
    // Counts change when names are removed too, not only added.
    _names = null;
    suggestionsVersion.value++;
    mediaChanges.value = change;
  }

  /// Bumped when the #NSFW / #Private switches change: open lists reload.
  final visibilityVersion = ValueNotifier<int>(0);

  /// Makes the open screens load again.
  void reloadScreens() => visibilityVersion.value++;

  /// Which hidden tags are shown. Saved on the server, so every app uses the same choice.
  Future<PrivacySettings> privacy() =>
      _call(() => _dio.get('/settings'), (d) => PrivacySettings.fromJson(d as Map<String, dynamic>));

  Future<PrivacySettings> setPrivacy({bool? showNsfw, bool? showPrivate}) async {
    final v = await _call(
      () => _dio.patch('/settings', data: {'showNsfw': ?showNsfw, 'showPrivate': ?showPrivate}),
      (d) => PrivacySettings.fromJson(d as Map<String, dynamic>),
    );
    groupEdited();
    visibilityVersion.value++;
    return v;
  }

  /// Albums left out of the daily feed (category names, or the unsorted folder).
  /// Saved on the server, so the web app and every device share them.
  Future<List<String>> feedHiddenAlbums() => _call(
    () => _dio.get('/settings'),
    (d) => ((d as Map<String, dynamic>)['feedHiddenAlbums'] as List<dynamic>? ?? const []).cast<String>(),
  );

  Future<List<String>> setFeedHiddenAlbums(List<String> albums) => _call(
    () => _dio.patch('/settings', data: {'feedHiddenAlbums': albums}),
    (d) => ((d as Map<String, dynamic>)['feedHiddenAlbums'] as List<dynamic>? ?? const []).cast<String>(),
  );

  /// After a group edit or delete: suggestions and names are read again.
  void groupEdited() {
    _suggestions.clear();
    _names = null;
    suggestionsVersion.value++;
  }

  static List<String> _front(List<String> added, List<String> list) {
    final keys = added.map((v) => v.toLowerCase()).toSet();
    return [...added, ...list.where((v) => !keys.contains(v.toLowerCase()))];
  }

  FolderSuggestions _withRecent(String key, String? sub, FolderSuggestions s) {
    final recent = _recent[key];
    if (recent == null) return s;
    // Folder names are offered as moves, not again as names (as on the server).
    final folders = {?sub?.toLowerCase(), ...s.primaryTags.map((p) => p.name.toLowerCase())};
    List<NameCount> merge(List<String> names, List<NameCount> list) {
      final have = list.map((n) => n.name.toLowerCase()).toSet();
      final extra = [
        for (final n in names)
          if (!have.contains(n.toLowerCase()) && !folders.contains(n.toLowerCase())) NameCount(n, 1),
      ];
      return [...extra, ...list];
    }

    return FolderSuggestions(
      subcategories: s.subcategories,
      primaryTags: s.primaryTags,
      people: merge(recent.people, s.people),
      characters: merge(recent.characters, s.characters),
      tags: merge(recent.tags, s.tags),
    );
  }

  Future<CategoryProfile> category(String name) => _call(
    () => _dio.get('/categories/${Uri.encodeComponent(name)}'),
    (d) => CategoryProfile.fromJson(d as Map<String, dynamic>),
  );

  /// Name filters for one highlight: a subcategory, or [MediaFilters.noSubcategory].
  Future<NameFilters> categoryFilters(String name, String sub) => _call(
    () => _dio.get('/categories/${Uri.encodeComponent(name)}/filters', queryParameters: {'sub': sub}),
    (d) => NameFilters.fromJson(d as Map<String, dynamic>),
  );

  Future<PageResult<MediaItem>> media(MediaFilters filters, {String? cursor, int limit = 60}) => _call(
    () => _dio.get('/media', queryParameters: {...filters.toQuery(), 'cursor': ?cursor, 'limit': limit}),
    _page,
  );

  /// Counters for the search screen, with the same filters as [media].
  Future<MediaStats> mediaStats(MediaFilters filters) => _call(
    () => _dio.get('/media/stats', queryParameters: filters.toQuery()),
    (d) => MediaStats.fromJson(d as Map<String, dynamic>),
  );

  Future<TagLists> tags() => _call(() => _dio.get('/media/tags'), (d) {
    final j = d as Map<String, dynamic>;
    List<NameCount> list(String k) =>
        (j[k] as List<dynamic>? ?? const []).map((e) => NameCount.fromJson(e as Map<String, dynamic>)).toList();
    return (topics: list('topics'), people: list('people'), characters: list('characters'));
  });

  Future<MediaItem> item(String id) =>
      _call(() => _dio.get('/media/$id'), (d) => MediaItem.fromJson(d as Map<String, dynamic>));

  /// Other files with the same content as [id], the original first.
  Future<List<({MediaItem item, bool original})>> copies(String id) => _versions('/media/$id/copies');

  /// Other versions of the same picture (recompressed, resized, other light), the best first.
  Future<List<({MediaItem item, bool original})>> similar(String id) => _versions('/media/$id/similar');

  Future<List<({MediaItem item, bool original})>> _versions(String path) => _call(
    () => _dio.get(path),
    (d) => [
      for (final e in (d as Map<String, dynamic>)['items'] as List<dynamic>)
        if (e is Map<String, dynamic>) (item: MediaItem.fromJson(e), original: e['original'] == true),
    ],
  );

  /// Every metadata tag of the file (EXIF, XMP, IPTC, file info), in ExifTool's order.
  Future<List<({String name, String value})>> exif(String id) => _call(
    () => _dio.get('/media/$id/exif'),
    (d) => [
      for (final e in (d as Map<String, dynamic>)['items'] as List<dynamic>)
        if (e is Map<String, dynamic>) (name: '${e['name']}', value: '${e['value']}'),
    ],
  );

  Future<List<MapCluster>> mapClusters(List<double> bbox, int zoom) => _call(
    () => _dio.get('/map', queryParameters: {'bbox': bbox.join(','), 'zoom': zoom}),
    (d) => ((d as Map<String, dynamic>)['clusters'] as List<dynamic>)
        .map((e) => MapCluster.fromJson(e as Map<String, dynamic>))
        .toList(),
  );

  /// Metadata / folder changes. `dryRun` returns the preview plan only.
  Future<PlanResult> bulkEdit(List<String> ids, Map<String, dynamic> changes, {required bool dryRun}) => _call(
    () => _dio.patch('/media/bulk', queryParameters: {'dryRun': '$dryRun'}, data: {'ids': ids, 'changes': changes}),
    (d) => PlanResult.fromJson(d as Map<String, dynamic>),
  );

  /// Moves files to the trash folder of their root (undoable from the web's History).
  Future<PlanResult> deleteMedia(List<String> ids, {required bool dryRun}) => _call(
    () => _dio.post('/media/delete', queryParameters: {'dryRun': '$dryRun'}, data: {'ids': ids}),
    (d) => PlanResult.fromJson(d as Map<String, dynamic>),
  );

  /// Photo editor: crop / resize into a new JPEG next to the original.
  Future<PlanResult> editPhoto(String id, Map<String, dynamic> request, {required bool dryRun}) => _call(
    () => _dio.post('/media/$id/edit', queryParameters: {'dryRun': '$dryRun'}, data: request),
    (d) => PlanResult.fromJson(d as Map<String, dynamic>),
  );

  Future<OperationState> operation(String id) =>
      _call(() => _dio.get('/operations/$id'), (d) => OperationState.fromJson(d as Map<String, dynamic>));

  /// Polls an operation until it finishes. The server keeps working when the
  /// connection drops (the app in the background, switching networks), so
  /// network and server errors are retried for up to [patience].
  Future<OperationState> waitForOperation(
    String id, {
    Duration every = const Duration(seconds: 1),
    Duration patience = const Duration(minutes: 15),
    void Function(OperationState op)? onUpdate,
  }) async {
    DateTime? failingSince;
    while (true) {
      try {
        final op = await operation(id);
        failingSince = null;
        onUpdate?.call(op);
        if (!op.active) return op;
      } on ApiException catch (e) {
        final transient = e.statusCode == null || e.statusCode! >= 500;
        failingSince ??= DateTime.now();
        if (!transient || DateTime.now().difference(failingSince) > patience) rethrow;
      }
      await Future<void>.delayed(every);
    }
  }

  Future<List<Person>> people() => _call(
    () => _dio.get('/people'),
    (d) => (d as List<dynamic>).map((e) => Person.fromJson(e as Map<String, dynamic>)).toList(),
  );

  /// Adds a person to the catalog (no photo changes), optionally linked to a contact.
  Future<Person> createPerson(String name, {String? contactId}) => _call(
    () => _dio.post('/people', data: {'name': name, 'contactId': ?contactId}),
    (d) => Person.fromJson(d as Map<String, dynamic>),
  );

  Future<Person> linkPerson(String key, String? contactId) => _call(
    () => _dio.patch('/people/${Uri.encodeComponent(key)}', data: {'contactId': contactId}),
    (d) => Person.fromJson(d as Map<String, dynamic>),
  );

  /// Characters catalog, most used first.
  Future<List<Character>> characters() => _call(
    () => _dio.get('/characters'),
    (d) => (d as List<dynamic>).map((e) => Character.fromJson(e as Map<String, dynamic>)).toList(),
  );

  /// Searches AniList through the server (cached there). Only [query] is sent.
  Future<List<AnilistResult>> lookupCharacters(String query) => _call(
    () => _dio.get('/characters/lookup', queryParameters: {'q': query}),
    (d) => (d as List<dynamic>).map((e) => AnilistResult.fromJson(e as Map<String, dynamic>)).toList(),
  );

  /// Adds a character to the catalog; with [anilistId] the server saves its name and picture.
  Future<Character> createCharacter({String? name, int? anilistId}) => _call(
    () => _dio.post('/characters', data: {'name': ?name, 'anilistId': ?anilistId}),
    (d) => Character.fromJson(d as Map<String, dynamic>),
  );

  /// Renames a tag or person in every photo (`PATCH /tags/:key`).
  Future<PlanResult> renameTag(String key, String name, {required bool dryRun}) => _call(
    () => _dio.patch('/tags/${Uri.encodeComponent(key)}', queryParameters: {'dryRun': '$dryRun'}, data: {'name': name}),
    (d) => PlanResult.fromJson(d as Map<String, dynamic>),
  );

  Future<List<PhoneContact>> contacts() => _call(
    () => _dio.get('/contacts'),
    (d) => (d as List<dynamic>).map((e) => PhoneContact.fromJson(e as Map<String, dynamic>)).toList(),
  );

  Future<({int contacts, int linked})> syncContacts(List<({String id, String name})> contacts) => _call(
    () => _dio.put('/contacts', data: {
      'contacts': [for (final c in contacts) {'id': c.id, 'name': c.name}],
    }),
    (d) => (contacts: ((d as Map)['contacts'] as num).toInt(), linked: (d['linked'] as num).toInt()),
  );

  Future<String> uploadAvatar(String contactId, String base64Jpeg) => _call(
    () => _dio.put('/contacts/${Uri.encodeComponent(contactId)}/avatar', data: {'data': base64Jpeg}),
    (d) => (d as Map)['avatarHash'] as String,
  );

  /// Relative URL of a contact's photo (cache-busted by its hash).
  static String avatarUrl(String contactId, String hash) =>
      '/api/contacts/${Uri.encodeComponent(contactId)}/avatar?v=$hash';

  Future<LibraryStatus> libraryStatus() =>
      _call(() => _dio.get('/library/status'), (d) => LibraryStatus.fromJson(d as Map<String, dynamic>));

  Future<void> sync() => _call(() => _dio.post('/library/scan', data: <String, dynamic>{}), (_) {});
}
