import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/quick_classify.dart';
import 'thumb.dart';

/// One feed post with quick classification: favorite star and shortcuts from
/// the file's folder (see quick_classify.dart). Taps apply right away, one
/// operation at a time per file; [onChanged] gets the updated file.
class PostCard extends StatefulWidget {
  const PostCard({super.key, required this.media, required this.onOpen, required this.onChanged});
  final MediaItem media;
  final VoidCallback onOpen;
  final ValueChanged<MediaItem> onChanged;

  @override
  State<PostCard> createState() => _PostCardState();
}

class _PostCardState extends State<PostCard> {
  late MediaItem _media = widget.media;
  FolderSuggestions _suggestions = FolderSuggestions.empty;
  String? _suggestionsFor;

  /// Shortcut being applied (spinner on its chip); others wait until it is done.
  QuickAction? _running;

  late final ApiClient _api = context.read<ApiClient>();

  @override
  void initState() {
    super.initState();
    _loadSuggestions();
    _api.suggestionsVersion.addListener(_suggestionsChanged);
  }

  @override
  void dispose() {
    _api.suggestionsVersion.removeListener(_suggestionsChanged);
    super.dispose();
  }

  /// Another post (or the viewer) edited a file: names added there are offered here too.
  void _suggestionsChanged() {
    _suggestionsFor = null;
    _loadSuggestions();
  }

  @override
  void didUpdateWidget(covariant PostCard old) {
    super.didUpdateWidget(old);
    if (widget.media != old.media && _running == null) {
      _media = widget.media;
      _loadSuggestions();
    }
  }

  Future<void> _loadSuggestions() async {
    final m = _media;
    final key = '${m.category}|${m.subcategory}';
    if (key == _suggestionsFor) return;
    _suggestionsFor = key;
    if (m.category == null) {
      setState(() => _suggestions = FolderSuggestions.empty);
      return;
    }
    try {
      final s = await _api.suggestions(m.category!, m.subcategory);
      if (mounted && _suggestionsFor == key) setState(() => _suggestions = s);
    } catch (_) {
      // Shortcuts are optional.
    }
  }

  Future<void> _apply(QuickAction action) async {
    if (_running != null) return;
    final api = _api;
    final messenger = ScaffoldMessenger.of(context);
    final before = _media;
    setState(() => _running = action);
    try {
      final result = await api.bulkEdit([_media.id], quickChanges(_media, action), dryRun: false);
      final id = result.operationId;
      if (id != null) {
        final op = await api.waitForOperation(id, every: const Duration(milliseconds: 500));
        if (!op.ok) messenger.showSnackBar(SnackBar(content: Text(op.error ?? 'Could not apply the change')));
      } else if (result.plan.allWarnings.isNotEmpty) {
        messenger.showSnackBar(SnackBar(content: Text(result.plan.allWarnings.first)));
      }
      final fresh = await api.item(_media.id);
      if (!mounted) return;
      setState(() => _media = fresh);
      widget.onChanged(fresh);
      // Last: a list may drop this post (moved to another subcategory).
      api.mediaEdited(before, fresh);
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('$e')));
    } finally {
      if (mounted) setState(() => _running = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = _media;
    final theme = Theme.of(context);
    final muted = theme.colorScheme.outline;
    final actions = quickActions(m, _suggestions);
    final folder = [?m.subcategory, ?m.primaryTag].join(' / ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ListTile(
            dense: true,
            title: Text(m.category ?? 'Not sorted', style: const TextStyle(fontWeight: FontWeight.w600)),
            subtitle: folder.isEmpty ? null : Text(folder),
            trailing: Text(formatTakenAt(m, withTime: false), style: TextStyle(color: muted, fontSize: 12)),
            onTap: m.category == null ? null : () => context.push('/p/${Uri.encodeComponent(m.category!)}'),
          ),
          GestureDetector(
            onTap: widget.onOpen,
            child: AspectRatio(
              aspectRatio: m.aspectRatio.clamp(0.8, 1.91),
              child: Hero(
                tag: 'media-${m.id}',
                child: MediaThumb(media: m, size: ThumbSize.large),
              ),
            ),
          ),
          SizedBox(
            height: 48,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 4),
              children: [
                _busyOr(
                  const QuickAction(QuickKind.favorite),
                  IconButton(
                    tooltip: m.favorite ? 'Remove from favorites' : 'Favorite',
                    icon: Icon(m.favorite ? Icons.star : Icons.star_border, color: m.favorite ? Colors.amber : null),
                    onPressed: _running == null ? () => _apply(const QuickAction(QuickKind.favorite)) : null,
                  ),
                ),
                for (final a in actions) Padding(padding: const EdgeInsets.only(right: 6), child: _chip(a)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (m.placeName != null) Text('📍 ${m.placeName}', style: TextStyle(color: muted, fontSize: 12)),
                if (m.description != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(m.description!)),
                if (m.tags.isNotEmpty || m.people.isNotEmpty || m.characters.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      [...m.tags.map((t) => '#$t'), ...m.people, ...m.characters.map((c) => '🎭 $c')].join('  '),
                      style: TextStyle(color: theme.colorScheme.primary),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _busyOr(QuickAction a, Widget child) {
    final r = _running;
    if (r != null && r.kind == a.kind && r.name == a.name) {
      return const SizedBox(width: 48, child: Center(child: SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))));
    }
    return child;
  }

  Widget _chip(QuickAction a) {
    final on = isActive(_media, a);
    final icon = switch (a.kind) {
      QuickKind.subcategory || QuickKind.primaryTag => Icons.drive_file_move_outline,
      QuickKind.person => Icons.person_outline,
      QuickKind.character => Icons.theater_comedy_outlined,
      _ => null,
    };
    final r = _running;
    final busy = r != null && r.kind == a.kind && r.name == a.name;
    return FilterChip(
      avatar: busy
          ? const SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2))
          : (icon == null ? null : Icon(icon, size: 16)),
      label: Text(a.kind == QuickKind.tag ? '#${a.name}' : a.name),
      tooltip: switch (a.kind) {
        QuickKind.subcategory => on ? 'Move back to ${_media.category}' : 'Move to ${_media.category}/${a.name}',
        QuickKind.primaryTag => on ? 'Move up to ${_media.subcategory}' : 'Move to ${_media.subcategory}/${a.name}',
        _ => null,
      },
      selected: on,
      showCheckmark: false,
      onSelected: _running == null ? (_) => _apply(a) : null,
    );
  }
}
