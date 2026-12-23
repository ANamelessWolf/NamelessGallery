import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/media_events.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../core/theme.dart';
import '../widgets/group_selection.dart';
import '../widgets/hud.dart';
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
  PagedController<MediaItem> get selectableList => _list;

  @override
  void groupEdited() {
    setState(_reloadProfile);
    _list.reset();
  }

  void _reloadProfile() {
    _profile = _api.category(widget.name);
    _subNames = _sub == null ? null : _api.categoryFilters(widget.name, _sub!);
  }

  /// Picks a highlight: its own names become the filters, so the previous name filters are cleared.
  void _pickHighlight(String? sub) => _apply(() {
    _sub = sub;
    _subNames = sub == null ? null : _api.categoryFilters(widget.name, sub);
    _tags.clear();
    _person = null;
    _character = null;
  });

  @override
  String get location => '/p/${widget.name}';

  /// A file that left this category, or the highlight being shown, leaves the list.
  @override
  bool shouldRemove(MediaChange change) {
    final m = change.after;
    // Files without a category are browsed by the unsorted folder they are in.
    final album = m.category ?? (m.inbox ? m.path.split('/').first : '');
    if (album.toLowerCase() != widget.name.toLowerCase()) return true;
    if (_duplicates && !m.duplicate && !m.hasCopies) return true;
    if (_similar && !m.similar && !m.hasSimilar) return true;
    if (_unknown && (m.people.isNotEmpty || m.characters.isNotEmpty)) return true;
    return _sub != null && (m.subcategory ?? '').toLowerCase() != _sub!.toLowerCase();
  }

  /// "Select all" in these filters is used to delete: it never takes the originals or best versions.
  @override
  bool inSelectAll(MediaItem m) => _duplicates ? m.duplicate : (!_similar || m.similar);

  /// Grid or feed (posts with quick classification); remembered for the session.
  static GridLayout _layout = GridLayout.grid;

  late final ApiClient _api = context.read<ApiClient>();
  late Future<CategoryProfile> _profile = _api.category(widget.name);
  String? _sub;

  /// Names used in the selected highlight; null shows the whole profile's.
  Future<NameFilters>? _subNames;
  final Set<String> _tags = {};
  String? _person;
  String? _character;

  /// Only files without names, to tag them (shown as posts with quick edit).
  bool _untagged = false;

  /// Only files with copies and the copies, shown in the grid to select and delete them.
  bool _duplicates = false;

  /// Only photos saved more than once, shown in the grid to compare and delete them.
  bool _similar = false;

  /// Only files without people or characters, to name who is in them (shown as posts with quick edit).
  bool _unknown = false;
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
    duplicates: _duplicates,
    similar: _similar,
    unknown: _unknown,
  );

  Future<PageResult<MediaItem>> _fetch(String? cursor) => _api.media(_filters, cursor: cursor);

  @override
  void initState() {
    super.initState();
    _list.loadMore();
    _api.visibilityVersion.addListener(groupEdited);
  }

  @override
  void dispose() {
    _api.visibilityVersion.removeListener(groupEdited);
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
    final grid = _layout.isGrid;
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
                toolbarHeight: 64,
                title: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const HudLabel('Album /', color: Hud.accent),
                    Text(
                      widget.name.toUpperCase(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 26, height: 1),
                    ),
                  ],
                ),
                actions: [
                  if (grid) selectButton(),
                  GridLayout.toggle(
                    current: _layout,
                    onPressed: () => setState(() {
                      _layout = _layout.next;
                      // Selecting stays from grid to bento; the feed has no selection.
                      if (!_layout.isGrid) selected = null;
                    }),
                  ),
                ],
              ),
        body: RefreshIndicator(
          onRefresh: () async {
            _api.clearSuggestions();
            setState(_reloadProfile);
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
                if (_layout == GridLayout.feed)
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
                    bento: _layout == GridLayout.bento,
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
    Widget stat(int n, String label) => Column(
      children: [
        Text('$n', style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 24, height: 1.1)),
        HudLabel(label, size: 10.5),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(3),
                decoration: const BoxDecoration(shape: BoxShape.circle, border: Border.fromBorderSide(BorderSide(color: Hud.accent, width: 2))),
                child: CircleAvatar(
                radius: 40,
                child: p.category.cover == null
                    ? null
                    : ClipOval(
                        child: SizedBox.expand(child: MediaThumb(media: p.category.cover!, showBadges: false)),
                      ),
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
              _highlight(label: 'All', selected: _sub == null, onTap: () => _pickHighlight(null)),
              for (final s in p.subcategories)
                _highlight(
                  label: s.name ?? 'No subcategory',
                  cover: s.cover,
                  selected: _sub == (s.name ?? MediaFilters.noSubcategory),
                  onTap: () => _pickHighlight(s.name ?? MediaFilters.noSubcategory),
                ),
            ],
          ),
        ),
        _nameFilters(p),
        const SizedBox(height: 8),
      ],
    );
  }

  /// Filter chips: Untagged and the tags on the first row, people and characters on the second.
  /// In a highlight they are the names used in it; in "All", the whole profile's.
  Widget _nameFilters(CategoryProfile p) {
    final sub = _subNames;
    if (sub == null) return _nameRows(p.names);
    return FutureBuilder<NameFilters>(
      future: sub,
      // While a highlight's names load, only Untagged shows.
      builder: (context, snap) => _nameRows(snap.data ?? NameFilters()),
    );
  }

  Widget _nameRows(NameFilters names) {
    Widget chip(Widget c) => Padding(padding: const EdgeInsets.only(right: 6), child: c);
    Widget row(List<Widget> chips) => SizedBox(
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        children: chips,
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        row([
          chip(
            FilterChip(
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
                  _layout = GridLayout.feed;
                }
              }),
            ),
          ),
          chip(
            FilterChip(
              avatar: const Icon(Icons.content_copy, size: 16),
              label: const Text('Duplicates'),
              tooltip: 'Files with the same content: the original and its copies',
              selected: _duplicates,
              onSelected: (on) => _apply(() {
                _duplicates = on;
                if (on) _similar = false;
                // The grid, to select the copies and delete them.
                if (on && !_layout.isGrid) _layout = GridLayout.grid;
              }),
            ),
          ),
          chip(
            FilterChip(
              avatar: const Icon(Icons.photo_library_outlined, size: 16),
              label: const Text('Similar'),
              tooltip: 'The same photo saved twice: the best version and the similar ones',
              selected: _similar,
              onSelected: (on) => _apply(() {
                _similar = on;
                if (on) _duplicates = false;
                if (on && !_layout.isGrid) _layout = GridLayout.grid;
              }),
            ),
          ),
          for (final t in names.tags)
            chip(
              FilterChip(
                label: Text('#${t.name}'),
                selected: _tags.contains(t.name),
                onSelected: (on) => _apply(() {
                  _untagged = false;
                  on ? _tags.add(t.name) : _tags.remove(t.name);
                }),
              ),
            ),
        ]),
        row([
          chip(
            FilterChip(
              avatar: const Icon(Icons.person_off_outlined, size: 16),
              label: const Text('Unknown'),
              tooltip: 'No people or characters yet',
              selected: _unknown,
              onSelected: (on) => _apply(() {
                // Files without anyone: person and character filters cannot apply.
                _unknown = on;
                if (on) {
                  _person = null;
                  _character = null;
                  _layout = GridLayout.feed;
                }
              }),
            ),
          ),
          for (final person in names.people)
            chip(
              FilterChip(
                avatar: const Icon(Icons.person_outline, size: 16),
                label: Text(person.name),
                selected: _person == person.name,
                onSelected: (on) => _apply(() {
                  _untagged = false;
                  _unknown = false;
                  _person = on ? person.name : null;
                }),
              ),
            ),
          for (final c in names.characters)
            chip(
              FilterChip(
                avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                label: Text(c.name),
                selected: _character == c.name,
                onSelected: (on) => _apply(() {
                  _untagged = false;
                  _unknown = false;
                  _character = on ? c.name : null;
                }),
              ),
            ),
        ]),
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
