import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/media_events.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../widgets/group_selection.dart';
import '../widgets/media_grid.dart';
import '../widgets/post_card.dart';
import '../widgets/thumb.dart';
import 'viewer_screen.dart';

/// A category as a profile: highlights (subcategories), tag filters and a grid.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.name});
  final String name;

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> with RemovesChangedMedia, GroupSelection {
  @override
  PagedController<MediaItem> get mediaList => _list;

  @override
  List<MediaItem> get selectableItems => _list.items;

  @override
  void groupEdited() {
    setState(() => _profile = _api.category(widget.name));
    _list.reset();
  }

  @override
  String get location => '/p/${widget.name}';

  /// A file that left this category, or the highlight being shown, leaves the list.
  @override
  bool shouldRemove(MediaChange change) {
    final m = change.after;
    if ((m.category ?? '').toLowerCase() != widget.name.toLowerCase()) return true;
    return _sub != null && (m.subcategory ?? '').toLowerCase() != _sub!.toLowerCase();
  }

  /// Grid or feed (posts with quick classification); remembered for the session.
  static bool _feedView = false;

  late final ApiClient _api = context.read<ApiClient>();
  late Future<CategoryProfile> _profile = _api.category(widget.name);
  String? _sub;
  final Set<String> _tags = {};
  String? _person;
  String? _character;

  /// Only files without names, to tag them (shown as posts with quick edit).
  bool _untagged = false;
  late final PagedController<MediaItem> _list = PagedController(_fetch)..addListener(() => setState(() {}));

  MediaFilters get _filters => MediaFilters(
    category: widget.name,
    sub: _sub,
    tags: _tags.toList(),
    // Several tag chips show the files of any of them.
    anyTag: true,
    people: [?_person],
    characters: [?_character],
    untagged: _untagged,
  );

  Future<PageResult<MediaItem>> _fetch(String? cursor) => _api.media(_filters, cursor: cursor);

  @override
  void initState() {
    super.initState();
    _list.loadMore();
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  void _apply(VoidCallback change) {
    setState(change);
    _list.reset();
  }

  void _open(int i) => context.push('/viewer', extra: ViewerArgs(_list.items, i, loadMore: _list.loadMore));

  @override
  Widget build(BuildContext context) {
    final grid = !_feedView;
    return PopScope(
      // Back while selecting leaves selection mode.
      canPop: !selecting,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) stopSelecting();
      },
      child: Scaffold(
        appBar: selecting && grid
            ? selectionAppBar()
            : AppBar(
                title: Text(widget.name),
                actions: [
                  if (grid) selectButton(),
                  IconButton(
                    tooltip: _feedView ? 'Grid view' : 'Feed view',
                    icon: Icon(_feedView ? Icons.grid_view : Icons.view_agenda_outlined),
                    onPressed: () => setState(() {
                      _feedView = !_feedView;
                      selected = null;
                    }),
                  ),
                ],
              ),
        body: RefreshIndicator(
          onRefresh: () async {
            _api.clearSuggestions();
            setState(() => _profile = _api.category(widget.name));
            await _list.reset();
          },
          child: NotificationListener<ScrollNotification>(
            onNotification: (n) => loadMoreOnScroll(n, _list.loadMore),
            child: CustomScrollView(
              slivers: [
                SliverToBoxAdapter(
                  child: FutureBuilder<CategoryProfile>(
                    future: _profile,
                    builder: (context, snap) {
                      if (snap.hasError) {
                        return Padding(padding: const EdgeInsets.all(24), child: Text('${snap.error}'));
                      }
                      if (!snap.hasData) {
                        return const SizedBox(height: 180, child: Center(child: CircularProgressIndicator()));
                      }
                      return _header(snap.data!);
                    },
                  ),
                ),
                if (_feedView)
                  SliverList.builder(
                    itemCount: _list.items.length,
                    itemBuilder: (context, i) {
                      final width = MediaQuery.sizeOf(context).width;
                      return Center(
                        child: SizedBox(
                          width: width > 700 ? 620.0 : width,
                          child: PostCard(
                            key: ValueKey(_list.items[i].id),
                            media: _list.items[i],
                            onOpen: () => _open(i),
                            onChanged: (m) => _list.items[i] = m,
                          ),
                        ),
                      );
                    },
                  )
                else
                  SliverMediaGrid(
                    items: _list.items,
                    selected: selected,
                    onTap: (i) => selecting ? toggleSelected(_list.items[i]) : _open(i),
                  ),
                PagedFooter(
                  loading: _list.loading,
                  error: _list.error,
                  onRetry: _list.loadMore,
                  isEmpty: _list.items.isEmpty,
                  emptyText: 'No items match these filters.',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _header(CategoryProfile p) {
    final theme = Theme.of(context);
    Widget stat(int n, String label) => Column(
      children: [
        Text('$n', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
        Text(label, style: theme.textTheme.bodySmall),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              CircleAvatar(
                radius: 42,
                child: p.category.cover == null
                    ? null
                    : ClipOval(
                        child: SizedBox.expand(child: MediaThumb(media: p.category.cover!, showBadges: false)),
                      ),
              ),
              const SizedBox(width: 24),
              Expanded(
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    stat(p.category.photos, 'photos'),
                    stat(p.category.videos, 'videos'),
                    stat(p.category.subcategories, 'highlights'),
                  ],
                ),
              ),
            ],
          ),
        ),
        SizedBox(
          height: 104,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: [
              _highlight(label: 'All', selected: _sub == null, onTap: () => _apply(() => _sub = null)),
              for (final s in p.subcategories)
                _highlight(
                  label: s.name ?? 'No subcategory',
                  cover: s.cover,
                  selected: _sub == (s.name ?? MediaFilters.noSubcategory),
                  onTap: () => _apply(() => _sub = s.name ?? MediaFilters.noSubcategory),
                ),
            ],
          ),
        ),
        SizedBox(
          height: 48,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: [
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: FilterChip(
                  avatar: const Icon(Icons.label_off_outlined, size: 16),
                  label: const Text('Untagged'),
                  tooltip: 'No tags, people or characters yet',
                  selected: _untagged,
                  onSelected: (on) => _apply(() {
                    // Untagged files carry no names: name filters cannot apply.
                    _untagged = on;
                    if (on) {
                      _tags.clear();
                      _person = null;
                      _character = null;
                      _feedView = true;
                    }
                  }),
                ),
              ),
              for (final t in p.tags)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: FilterChip(
                    label: Text('#${t.name}'),
                    selected: _tags.contains(t.name),
                    onSelected: (on) => _apply(() {
                      _untagged = false;
                      on ? _tags.add(t.name) : _tags.remove(t.name);
                    }),
                  ),
                ),
              for (final person in p.people)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: FilterChip(
                    avatar: const Icon(Icons.person_outline, size: 16),
                    label: Text(person.name),
                    selected: _person == person.name,
                    onSelected: (on) => _apply(() {
                      _untagged = false;
                      _person = on ? person.name : null;
                    }),
                  ),
                ),
              for (final c in p.characters)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: FilterChip(
                    avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                    label: Text(c.name),
                    selected: _character == c.name,
                    onSelected: (on) => _apply(() {
                      _untagged = false;
                      _character = on ? c.name : null;
                    }),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 8),
      ],
    );
  }

  Widget _highlight({required String label, MediaItem? cover, required bool selected, required VoidCallback onTap}) {
    final scheme = Theme.of(context).colorScheme;
    return GestureDetector(
      onTap: onTap,
      child: SizedBox(
        width: 80,
        child: Column(
          children: [
            Container(
              width: 66,
              height: 66,
              padding: const EdgeInsets.all(2),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: selected ? scheme.primary : scheme.outlineVariant, width: 2),
              ),
              child: ClipOval(
                child: cover == null
                    ? ColoredBox(
                        color: scheme.surfaceContainerHighest,
                        child: const Center(child: Icon(Icons.apps)),
                      )
                    : MediaThumb(media: cover, showBadges: false),
              ),
            ),
            const SizedBox(height: 4),
            Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
          ],
        ),
      ),
    );
  }
}
