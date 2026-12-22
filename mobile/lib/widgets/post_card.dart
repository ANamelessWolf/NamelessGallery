import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/feed_autoplay.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/quick_classify.dart';
import 'feed_video.dart';
import 'thumb.dart';

/// One feed post with quick classification (see quick_classify.dart): its
/// names as search links, then the favorite star, the names it has (tap to
/// remove) and folder moves, then a search box to add existing names. Taps
/// apply right away, one operation at a time per file; [onChanged] gets the
/// updated file. With [autoplay], a video plays in place while it is on screen.
class PostCard extends StatefulWidget {
  const PostCard({super.key, required this.media, required this.onOpen, required this.onChanged, this.autoplay});
  final MediaItem media;
  final FeedAutoplay? autoplay;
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
    final selected = selectedActions(m);
    final moves = moveActions(m, _suggestions);
    final names = nameLabels(m);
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
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Hero(
                    tag: 'media-${m.id}',
                    child: MediaThumb(media: m, size: ThumbSize.large),
                  ),
                  if (m.isVideo && widget.autoplay != null) FeedVideo(media: m, autoplay: widget.autoplay!),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (m.placeName != null) Text('📍 ${m.placeName}', style: TextStyle(color: muted, fontSize: 12)),
                if (m.description != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(m.description!)),
                // Each name opens its search results; back returns here.
                if (names.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Wrap(
                      children: [
                        for (final (i, (kind, name, label)) in names.indexed)
                          InkWell(
                            onTap: () => context.push(searchLink(kind, name)),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 2),
                              child: Text(
                                i < names.length - 1 ? '$label, ' : label,
                                style: TextStyle(color: theme.colorScheme.primary),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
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
                for (final a in [...selected, ...moves]) Padding(padding: const EdgeInsets.only(right: 6), child: _chip(a)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: _NameSearch(
              media: m,
              folder: _suggestions,
              enabled: _running == null,
              onPick: _apply,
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
      QuickKind.subcategory => Icons.drive_file_move_outline,
      QuickKind.primaryTag => Icons.collections_bookmark_outlined,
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
        QuickKind.primaryTag =>
          on ? 'Take out of the ${a.name} collection (stays in ${_media.subcategory})' : 'Move to the ${a.name} collection',
        _ => null,
      },
      selected: on,
      showCheckmark: false,
      onSelected: _running == null ? (_) => _apply(a) : null,
    );
  }
}

/// Search box under a post: type part of a name and pick an existing tag,
/// person or character to add it. Names that do not exist yet are added from
/// the Edit screen.
class _NameSearch extends StatefulWidget {
  const _NameSearch({required this.media, required this.folder, required this.enabled, required this.onPick});
  final MediaItem media;
  final FolderSuggestions folder;
  final bool enabled;
  final ValueChanged<QuickAction> onPick;

  @override
  State<_NameSearch> createState() => _NameSearchState();
}

class _NameSearchState extends State<_NameSearch> {
  late final ApiClient _api = context.read<ApiClient>();
  TagLists? _library;
  TextEditingController? _text;
  bool _noMatch = false;

  Future<void> _load() async {
    if (_library != null) return;
    try {
      final names = await _api.nameIndex();
      if (mounted) setState(() => _library = names);
    } catch (_) {
      // Retried on the next focus.
    }
  }

  @override
  void initState() {
    super.initState();
    _api.suggestionsVersion.addListener(_reset);
  }

  @override
  void dispose() {
    _api.suggestionsVersion.removeListener(_reset);
    super.dispose();
  }

  /// An edit may have added names to the library: read it again when needed.
  void _reset() => _library = null;

  List<QuickAction> _matches(String query) {
    final library = _library;
    if (library == null) {
      _load();
      return const [];
    }
    return searchNames(query, widget.media, widget.folder, library);
  }

  void _textChanged() {
    final text = _text?.text ?? '';
    final noMatch = text.trim().isNotEmpty && _library != null && _matches(text).isEmpty;
    if (noMatch != _noMatch) setState(() => _noMatch = noMatch);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Autocomplete<QuickAction>(
      optionsViewOpenDirection: OptionsViewOpenDirection.up,
      displayStringForOption: (a) => a.name,
      optionsBuilder: (value) => _matches(value.text),
      onSelected: (a) {
        _text?.clear();
        FocusManager.instance.primaryFocus?.unfocus();
        widget.onPick(a);
      },
      fieldViewBuilder: (context, controller, focus, onSubmit) {
        if (_text != controller) {
          _text?.removeListener(_textChanged);
          _text = controller..addListener(_textChanged);
        }
        return TextField(
          controller: controller,
          focusNode: focus,
          enabled: widget.enabled,
          onTap: _load,
          onSubmitted: (_) => onSubmit(),
          textInputAction: TextInputAction.done,
          decoration: InputDecoration(
            isDense: true,
            prefixIcon: const Icon(Icons.add, size: 18),
            hintText: 'Add a tag, person or character',
            helperText: _noMatch ? 'Not in the library: add new names from Edit' : null,
            border: const UnderlineInputBorder(),
          ),
        );
      },
      optionsViewBuilder: (context, onSelected, options) => Align(
        alignment: Alignment.bottomLeft,
        child: Material(
          elevation: 4,
          borderRadius: BorderRadius.circular(8),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 260, maxWidth: 360),
            child: ListView(
              padding: EdgeInsets.zero,
              shrinkWrap: true,
              children: [
                for (final a in options)
                  ListTile(
                    dense: true,
                    leading: Icon(switch (a.kind) {
                      QuickKind.person => Icons.person_outline,
                      QuickKind.character => Icons.theater_comedy_outlined,
                      _ => Icons.tag,
                    }, size: 18, color: theme.colorScheme.primary),
                    title: Text(a.name),
                    subtitle: Text(switch (a.kind) {
                      QuickKind.person => 'Person',
                      QuickKind.character => 'Character',
                      _ => 'Tag',
                    }),
                    onTap: () => onSelected(a),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
