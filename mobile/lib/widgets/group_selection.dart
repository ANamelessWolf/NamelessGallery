import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../screens/edit_details_screen.dart';
import 'plan_flow.dart';

/// Selection mode for a grid of files: a round check on each cell, then edit
/// the group (names they share, folder) or delete it. Used by the profile and
/// search screens.
mixin GroupSelection<T extends StatefulWidget> on State<T> {
  /// Ids picked; null = not selecting.
  Set<String>? selected;

  /// The files on screen.
  List<MediaItem> get selectableItems;

  /// After a group edit: reload the list (files may have left it).
  void groupEdited();

  bool get selecting => selected != null;

  void startSelecting() => setState(() => selected = {});

  void stopSelecting() => setState(() => selected = null);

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
    final all = selectableItems.isNotEmpty && picked.length == selectableItems.length;
    return AppBar(
      leading: IconButton(tooltip: 'Cancel', icon: const Icon(Icons.close), onPressed: stopSelecting),
      title: Text(picked.isEmpty ? 'Select files' : '${picked.length} selected'),
      actions: [
        IconButton(
          tooltip: all ? 'Select none' : 'Select all loaded',
          icon: Icon(all ? Icons.deselect : Icons.select_all),
          onPressed: () => setState(() => selected = all ? {} : {for (final m in selectableItems) m.id}),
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
    final ran = await Navigator.of(
      context,
    ).push<bool>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => EditDetailsScreen.group(items: picked)));
    if (ran != true || !mounted) return;
    api.groupEdited();
    stopSelecting();
    groupEdited();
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
    if (op == null || !op.ok || !mounted) return;
    final ids = {for (final m in picked) m.id};
    setState(() => selectableItems.removeWhere((m) => ids.contains(m.id)));
    api.groupEdited();
    stopSelecting();
  }
}
