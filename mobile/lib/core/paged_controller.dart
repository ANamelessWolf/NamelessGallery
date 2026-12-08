import 'package:flutter/foundation.dart';

import 'models.dart';

typedef PageFetcher<T> = Future<PageResult<T>> Function(String? cursor);

/// Cursor-based infinite list.
class PagedController<T> extends ChangeNotifier {
  PagedController(this._fetch);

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
