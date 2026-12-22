/// App-wide notice that a file was edited, so open lists and suggestions
/// follow without a pull to refresh.
library;

import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import 'models.dart';
import 'paged_controller.dart';

String _key(String? v) => (v ?? '').toLowerCase();

/// One edited file: its values before and after the operation.
class MediaChange {
  const MediaChange(this.before, this.after);
  final MediaItem before;
  final MediaItem after;

  /// Moved to another category or subcategory.
  bool get changedFolder =>
      _key(before.category) != _key(after.category) || _key(before.subcategory) != _key(after.subcategory);

  /// Names on the file now that it did not have before.
  List<String> get addedPeople => _added(before.people, after.people);
  List<String> get addedCharacters => _added(before.characters, after.characters);
  List<String> get addedTags => _added(before.tags, after.tags);

  static List<String> _added(List<String> before, List<String> after) {
    final old = before.map((v) => v.toLowerCase()).toSet();
    return [for (final v in after) if (!old.contains(v.toLowerCase())) v];
  }
}

/// Last edit; listeners get every one (each change is a new object).
final mediaChanges = ValueNotifier<MediaChange?>(null);

/// Ids of the files deleted last; every open list drops them (see
/// [PagedController]). Each deletion is a new set, so listeners get every one.
final mediaDeleted = ValueNotifier<Set<String>>(const {});

/// Tells every open list that these files were deleted.
void announceDeleted(Iterable<String> ids) {
  final set = ids.toSet();
  if (set.isNotEmpty) mediaDeleted.value = set;
}

/// For screens that show a [PagedController] list of files: drops a file
/// when [shouldRemove] says the edit took it out of the list. While another
/// screen (the viewer, which shares the list) is on top, the removal waits
/// until this screen is visible again.
mixin RemovesChangedMedia<T extends StatefulWidget> on State<T> {
  PagedController<MediaItem> get mediaList;

  /// Router location of this screen, not encoded, e.g. `/` or `/p/Full Metal`.
  String get location;

  bool shouldRemove(MediaChange change);

  /// Called after files were removed (e.g. to tell the user).
  void onRemoved(List<MediaChange> removed) {}

  final Map<String, MediaChange> _pending = {};
  GoRouterDelegate? _router;

  @override
  void initState() {
    super.initState();
    mediaChanges.addListener(_onChange);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final router = GoRouter.of(context).routerDelegate;
    if (router != _router) {
      _router?.removeListener(_flush);
      _router = router..addListener(_flush);
    }
  }

  @override
  void dispose() {
    mediaChanges.removeListener(_onChange);
    _router?.removeListener(_flush);
    super.dispose();
  }

  bool get _visible {
    final path = _router?.currentConfiguration.uri.path;
    return mounted && path != null && Uri.decodeComponent(path) == location;
  }

  void _onChange() {
    final change = mediaChanges.value;
    if (change == null || !shouldRemove(change)) return;
    if (!mediaList.items.any((m) => m.id == change.after.id)) return;
    _pending[change.after.id] = change;
    _flush();
  }

  void _flush() {
    if (_pending.isEmpty || !_visible) return;
    final removed = _pending.values.toList();
    _pending.clear();
    final ids = removed.map((c) => c.after.id).toSet();
    // After the current frame: the router notifies during navigation.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      setState(() => mediaList.items.removeWhere((m) => ids.contains(m.id)));
      onRemoved(removed);
    });
  }
}
