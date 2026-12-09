import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../widgets/group_selection.dart';
import '../widgets/media_grid.dart';
import '../widgets/post_card.dart';
import 'viewer_screen.dart';

/// Combinable search: text, category, tags, people, characters, dates, type.
class SearchScreen extends StatefulWidget {
  const SearchScreen({
    super.key,
    this.initialTags = const [],
    this.initialPeople = const [],
    this.initialCharacters = const [],
  });
  final List<String> initialTags;
  final List<String> initialPeople;
  final List<String> initialCharacters;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> with GroupSelection {
  @override
  PagedController<MediaItem> get selectableList => _list;

  @override
  void groupEdited() => _list.reset();

  /// Grid or feed (posts with quick classification); remembered for the session.
  static GridLayout _layout = GridLayout.grid;

  late final ApiClient _api = context.read<ApiClient>();
  final _text = TextEditingController();
  late MediaFilters _filters = MediaFilters(
    tags: widget.initialTags,
    people: widget.initialPeople,
    characters: widget.initialCharacters,
  );
  late final PagedController<MediaItem> _list = PagedController(_fetch)..addListener(() => setState(() {}));
  late Future<List<CategorySummary>> _categories = _api.categories();
  late Future<TagLists> _tags = _api.tags();

  /// #NSFW / #Private visibility changed in Settings: names and results are read again.
  void _visibilityChanged() {
    setState(() {
      _categories = _api.categories();
      _tags = _api.tags();
    });
    if (!_filters.isEmpty) _list.reset();
  }

  Future<PageResult<MediaItem>> _fetch(String? cursor) => _api.media(_filters, cursor: cursor);

  @override
  void initState() {
    super.initState();
    if (!_filters.isEmpty) _list.loadMore();
    _api.visibilityVersion.addListener(_visibilityChanged);
  }

  @override
  void didUpdateWidget(covariant SearchScreen old) {
    super.didUpdateWidget(old);
    if (old.initialTags.join() != widget.initialTags.join() ||
        old.initialPeople.join() != widget.initialPeople.join() ||
        old.initialCharacters.join() != widget.initialCharacters.join()) {
      _set(MediaFilters(tags: widget.initialTags, people: widget.initialPeople, characters: widget.initialCharacters));
    }
  }

  @override
  void dispose() {
    _api.visibilityVersion.removeListener(_visibilityChanged);
    _text.dispose();
    _list.dispose();
    super.dispose();
  }

  void _set(MediaFilters f) {
    setState(() => _filters = f);
    if (f.isEmpty) {
      _list.items.clear();
      setState(() {});
    } else {
      _list.reset();
    }
  }

  MediaFilters _rebuild({
    String? q,
    String? category,
    bool clearCategory = false,
    List<String>? tags,
    List<String>? people,
    List<String>? characters,
    DateTimeRange? range,
    bool clearRange = false,
    String? type,
    bool clearType = false,
    bool? favorite,
  }) {
    final f = _filters;
    return MediaFilters(
      q: q ?? f.q,
      category: clearCategory ? null : (category ?? f.category),
      tags: tags ?? f.tags,
      people: people ?? f.people,
      characters: characters ?? f.characters,
      from: clearRange ? null : (range?.start ?? f.from),
      to: clearRange ? null : (range?.end ?? f.to),
      type: clearType ? null : (type ?? f.type),
      favorite: favorite ?? f.favorite,
    );
  }

  Future<void> _pickDates() async {
    final now = DateTime.now();
    final range = await showDateRangePicker(
      context: context,
      firstDate: DateTime(1900),
      lastDate: now,
      initialDateRange: _filters.from != null && _filters.to != null
          ? DateTimeRange(start: _filters.from!, end: _filters.to!)
          : null,
    );
    if (range != null) _set(_rebuild(range: range));
  }

  void _open(int i) => context.push('/viewer', extra: ViewerArgs(_list.items, i, loadMore: _list.loadMore));

  @override
  Widget build(BuildContext context) {
    final f = _filters;
    final dateText = f.from == null
        ? 'Any date'
        : '${DateFormat.yMMMd().format(f.from!)} – ${DateFormat.yMMMd().format(f.to!)}';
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
                title: TextField(
                  controller: _text,
                  textInputAction: TextInputAction.search,
                  decoration: const InputDecoration(hintText: 'Search name, place, tag…', border: InputBorder.none),
                  onSubmitted: (v) => _set(_rebuild(q: v.trim())),
                ),
                actions: [
                  if (grid && _list.items.isNotEmpty) selectButton(),
                  GridLayout.toggle(
                    current: _layout,
                    onPressed: () => setState(() {
                      _layout = _layout.next;
                      // Selecting stays from grid to bento; the feed has no selection.
                      if (!_layout.isGrid) selected = null;
                    }),
                  ),
                  if (!f.isEmpty)
                    IconButton(
                      tooltip: 'Clear',
                      icon: const Icon(Icons.clear),
                      onPressed: () {
                        _text.clear();
                        _set(const MediaFilters());
                      },
                    ),
                ],
              ),
        body: NotificationListener<ScrollNotification>(
          onNotification: (n) => loadMoreOnScroll(n, _list.loadMore),
          child: CustomScrollView(
            slivers: [
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      FutureBuilder<List<CategorySummary>>(
                        future: _categories,
                        builder: (context, snap) => PopupMenuButton<String>(
                          onSelected: (v) => _set(v.isEmpty ? _rebuild(clearCategory: true) : _rebuild(category: v)),
                          itemBuilder: (_) => [
                            const PopupMenuItem(value: '', child: Text('Any category')),
                            for (final c in snap.data ?? <CategorySummary>[])
                              PopupMenuItem(value: c.name, child: Text(c.name)),
                          ],
                          child: Chip(
                            avatar: const Icon(Icons.folder_outlined, size: 18),
                            label: Text(f.category ?? 'Category'),
                          ),
                        ),
                      ),
                      ActionChip(
                        avatar: const Icon(Icons.date_range, size: 18),
                        label: Text(dateText),
                        onPressed: _pickDates,
                      ),
                      if (f.from != null)
                        ActionChip(label: const Text('Any date'), onPressed: () => _set(_rebuild(clearRange: true))),
                      ChoiceChip(
                        label: const Text('Photos'),
                        selected: f.type == 'image',
                        onSelected: (on) => _set(on ? _rebuild(type: 'image') : _rebuild(clearType: true)),
                      ),
                      ChoiceChip(
                        label: const Text('Videos'),
                        selected: f.type == 'video',
                        onSelected: (on) => _set(on ? _rebuild(type: 'video') : _rebuild(clearType: true)),
                      ),
                      FilterChip(
                        label: const Text('Favorites'),
                        selected: f.favorite == true,
                        onSelected: (on) => _set(
                          MediaFilters(
                            q: f.q,
                            category: f.category,
                            tags: f.tags,
                            people: f.people,
                            characters: f.characters,
                            from: f.from,
                            to: f.to,
                            type: f.type,
                            favorite: on ? true : null,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: FutureBuilder(
                  future: _tags,
                  builder: (context, snap) {
                    final data = snap.data;
                    if (data == null) return const SizedBox.shrink();
                    return SizedBox(
                      height: 48,
                      child: ListView(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        children: [
                          for (final t in data.topics.take(60))
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: FilterChip(
                                label: Text('#${t.name}'),
                                selected: f.tags.contains(t.name),
                                onSelected: (on) =>
                                    _set(_rebuild(tags: on ? [...f.tags, t.name] : (f.tags.toList()..remove(t.name)))),
                              ),
                            ),
                          for (final p in data.people)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: FilterChip(
                                avatar: const Icon(Icons.person_outline, size: 16),
                                label: Text(p.name),
                                selected: f.people.contains(p.name),
                                onSelected: (on) => _set(
                                  _rebuild(people: on ? [...f.people, p.name] : (f.people.toList()..remove(p.name))),
                                ),
                              ),
                            ),
                          for (final c in data.characters)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: FilterChip(
                                avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                                label: Text(c.name),
                                selected: f.characters.contains(c.name),
                                onSelected: (on) => _set(
                                  _rebuild(
                                    characters: on
                                        ? [...f.characters, c.name]
                                        : (f.characters.toList()..remove(c.name)),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    );
                  },
                ),
              ),
              if (f.isEmpty)
                const SliverFillRemaining(
                  hasScrollBody: false,
                  child: Center(child: Text('Pick a filter or type to search.')),
                )
              else ...[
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
                  emptyText: 'No results.',
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
