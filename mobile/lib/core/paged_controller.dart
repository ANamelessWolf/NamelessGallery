import 'package:flutter/foundation.dart';

import 'media_events.dart';
import 'models.dart';

typedef PageFetcher<T> = Future<PageResult<T>> Function(String? cursor);

/// Cursor-based infinite list. A list of files drops the ones deleted
/// anywhere in the app ([announceDeleted]) without a refresh.
class PagedController<T> extends ChangeNotifier {
  PagedController(this._fetch) {
    mediaDeleted.addListener(_dropDeleted);
  }

  void _dropDeleted() {
    final ids = mediaDeleted.value;
    if (ids.isEmpty) return;
    items.removeWhere((e) => e is MediaItem && ids.contains(e.id));
    // Always: the viewer shares this list and may have removed the file already.
    notifyListeners();
  }

  @override
  void dispose() {
    mediaDeleted.removeListener(_dropDeleted);
    super.dispose();
  }

  PageFetcher<T> _fetch;
  final List<T> items = [];
  String? _cursor;
  bool loading = false;
  bool done = false;
  String? error;
  int _generation = 0;

  /// Replaces the fetcher (new filters) and reloads.
  Future<void> reset([PageFetcher<T>? fetch]) {
    if (fetch != null) _fetch = fetch;
    _generation++;
    items.clear();
    _cursor = null;
    loading = false;
    done = false;
    error = null;
    notifyListeners();
    return loadMore();
  }

  Future<void> loadMore() async {
    if (loading || done) return;
    loading = true;
    error = null;
    notifyListeners();
    final generation = _generation;
    try {
      final page = await _fetch(_cursor);
      if (generation != _generation) return;
      items.addAll(page.items);
      _cursor = page.nextCursor;
      done = page.nextCursor == null;
    } catch (e) {
      if (generation != _generation) return;
      error = e.toString();
    } finally {
      if (generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }
}
