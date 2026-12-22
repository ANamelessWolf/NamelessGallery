import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/media_events.dart';
import '../core/models.dart';
import '../core/organize.dart';
import '../core/paged_controller.dart';
import '../screens/edit_details_screen.dart';
import 'plan_flow.dart';

/// Selection mode for a grid of files: a round check on each cell, then edit
/// the group (names they share, folder) or delete it. Used by the profile and
/// search screens.
mixin GroupSelection<T extends StatefulWidget> on State<T> {
  /// Ids picked; null = not selecting.
  Set<String>? selected;

  /// The list on screen; "select all" loads its remaining pages first.
  PagedController<MediaItem> get selectableList;

  List<MediaItem> get selectableItems => selectableList.items;

  /// The most files one group action takes (the server's plan limit).
  static const maxFiles = 5000;

  /// While "select all" loads the remaining pages.
  bool _loadingAll = false;

  /// After a group edit: reload the list (files may have left it).
  void groupEdited();

  /// Whether "select all" takes this file.
  bool inSelectAll(MediaItem m) => true;

  bool get selecting => selected != null;

  void startSelecting() => setState(() => selected = {});

  void stopSelecting() => setState(() => selected = null);

  /// Selects every file of the list, not only the pages loaded so far.
  Future<void> _selectAll() async {
    final list = selectableList;
    setState(() => _loadingAll = true);
    while (!list.done && list.error == null && list.items.length < maxFiles && mounted) {
      final before = list.items.length;
      await list.loadMore();
      // Another load was running (scrolling): wait for it instead of spinning.
      if (list.items.length == before && list.loading) await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    if (!mounted) return;
    setState(() {
      _loadingAll = false;
      if (selected != null) selected = {for (final m in list.items.where(inSelectAll).take(maxFiles)) m.id};
    });
    if (list.error != null || (!list.done && list.items.length >= maxFiles)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            list.error != null
                ? 'Could not load every file: ${list.error}'
                : 'Selected the first $maxFiles files',
          ),
        ),
      );
    }
  }

  void toggleSelected(MediaItem m) {
    final s = selected;
    if (s == null) return;
    setState(() => s.contains(m.id) ? s.remove(m.id) : s.add(m.id));
  }

  List<MediaItem> get _picked => [
    for (final m in selectableItems)
      if (selected?.contains(m.id) ?? false) m,
  ];

  /// Button next to the grid / feed toggle.
  Widget selectButton() =>
      IconButton(tooltip: 'Select', icon: const Icon(Icons.check_circle_outline), onPressed: startSelecting);

  /// App bar while selecting: count, select all, edit, delete.
  PreferredSizeWidget selectionAppBar() {
    final picked = _picked;
    final all =
        selectableList.done &&
        picked.isNotEmpty &&
        selectableItems.where(inSelectAll).every((m) => selected!.contains(m.id));
    return AppBar(
      leading: IconButton(tooltip: 'Cancel', icon: const Icon(Icons.close), onPressed: stopSelecting),
      title: Text(picked.isEmpty ? 'Select files' : '${picked.length} selected'),
      actions: [
        if (_loadingAll)
          const Padding(
            padding: EdgeInsets.all(14),
            child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
          )
        else
          IconButton(
            tooltip: all ? 'Select none' : 'Select all',
            icon: Icon(all ? Icons.deselect : Icons.select_all),
            onPressed: () => all ? setState(() => selected = {}) : _selectAll(),
          ),
        IconButton(
          tooltip: 'Edit',
          icon: const Icon(Icons.edit_outlined),
          onPressed: picked.isEmpty ? null : () => _edit(picked),
        ),
        IconButton(
          tooltip: 'Delete',
          icon: const Icon(Icons.delete_outline),
          onPressed: picked.isEmpty ? null : () => _delete(picked),
        ),
      ],
    );
  }

  Future<void> _edit(List<MediaItem> picked) async {
    final api = context.read<ApiClient>();
    final op = await Navigator.of(context).push<OperationState>(
      MaterialPageRoute(fullscreenDialog: true, builder: (_) => EditDetailsScreen.group(items: picked)),
    );
    if (op == null || !mounted) return;
    api.groupEdited();
    _keepFailed(op);
    groupEdited();
  }

  /// After a group action: only the files that failed stay selected, to fix them and retry.
  void _keepFailed(OperationState op) {
    final failed = op.failedIds;
    if (failed.isEmpty) {
      stopSelecting();
    } else {
      setState(() => selected = failed);
    }
  }

  Future<void> _delete(List<MediaItem> picked) async {
    final api = context.read<ApiClient>();
    final n = picked.length;
    final op = await previewAndApply(
      context,
      title: 'Delete $n ${n == 1 ? 'file' : 'files'}?',
      applyLabel: 'Delete $n',
      destructive: true,
      note:
          '$n ${n == 1 ? 'file is' : 'files are'} moved to the trash folder of the library, not erased. '
          'You can undo it in the web app (Organize → History).',
      request: (dryRun) => api.deleteMedia([for (final m in picked) m.id], dryRun: dryRun),
    );
    if (op == null || !op.changedSome || !mounted) return;
    // Files that failed stay in the list, selected.
    final failed = op.failedIds;
    final ids = {for (final m in picked) m.id}.difference(failed);
    setState(() => selectableItems.removeWhere((m) => ids.contains(m.id)));
    announceDeleted(ids);
    api.groupEdited();
    _keepFailed(op);
  }
}
