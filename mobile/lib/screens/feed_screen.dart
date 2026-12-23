import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/feed_autoplay.dart';
import '../core/home_signal.dart';
import '../core/media_events.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../widgets/hud.dart';
import '../widgets/media_grid.dart';
import '../widgets/post_card.dart';
import 'viewer_screen.dart';

/// Feed filters: this week / this month (in any year) and this year.
const feedPeriods = <(String?, String)>[
  (null, 'All'),
  ('week', 'This week'),
  ('month', 'This month'),
  ('year', 'This year'),
];

/// Instagram-like feed: one post per item, shuffled by a session seed.
class FeedScreen extends StatefulWidget {
  const FeedScreen({super.key});

  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen> with RemovesChangedMedia {
  @override
  PagedController<MediaItem> get mediaList => _list;

  @override
  String get location => '/';

  /// A file moved to another category or subcategory leaves the feed: it is classified.
  @override
  bool shouldRemove(MediaChange change) => change.changedFolder;

  @override
  void onRemoved(List<MediaChange> removed) {
    if (removed.length != 1) return;
    final m = removed.single.after;
    final to = [m.category ?? 'Not sorted', ?m.subcategory].join(' / ');
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Moved to $to')));
  }

  String? _seed;
  String? _period;
  final _scroll = ScrollController();

  void _toTop() {
    if (_scroll.hasClients && _scroll.offset > 0) {
      _scroll.animateTo(0, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic);
    }
  }

  late final PagedController<MediaItem> _list = PagedController(_fetch)..addListener(_changed);

  Future<PageResult<MediaItem>> _fetch(String? cursor) async {
    final page = await context.read<ApiClient>().feed(seed: _seed, cursor: cursor, period: _period);
    _seed = page.seed;
    return page;
  }

  void _changed() => setState(() {});

  /// The video on screen plays muted; none while the feed is not seen.
  final _autoplay = FeedAutoplay();
  final _viewportKey = GlobalKey();
  ValueListenable<TickerModeData>? _tickers;
  late final AppLifecycleListener _lifecycle;

  Rect? _viewport() {
    final box = _viewportKey.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.attached || !box.hasSize) return null;
    return box.localToGlobal(Offset.zero) & box.size;
  }

  /// Another tab or a pushed screen (the viewer) turns this one's tickers off.
  void _suspendIfHidden() {
    final seen = _tickers?.value.enabled ?? true;
    final foreground = WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    _autoplay.suspended = !seen || !foreground;
    if (seen && foreground) _autoplay.measureSoon();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final tickers = TickerMode.getValuesNotifier(context);
    if (tickers != _tickers) {
      _tickers?.removeListener(_suspendIfHidden);
      _tickers = tickers..addListener(_suspendIfHidden);
      _suspendIfHidden();
    }
  }

  /// Bumped when #NSFW / #Private visibility changes in Settings.
  late final ValueNotifier<int> _visibility = context.read<ApiClient>().visibilityVersion;

  @override
  void initState() {
    super.initState();
    _list.loadMore();
    _autoplay.viewport = _viewport;
    _lifecycle = AppLifecycleListener(onStateChange: (_) => _suspendIfHidden());
    homePressed.addListener(_toTop);
    _visibility.addListener(_refresh);
  }

  @override
  void dispose() {
    homePressed.removeListener(_toTop);
    _visibility.removeListener(_refresh);
    _tickers?.removeListener(_suspendIfHidden);
    _lifecycle.dispose();
    _autoplay.dispose();
    _scroll.dispose();
    _list.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    _seed = null; // new shuffle
    context.read<ApiClient>().clearSuggestions();
    await _list.reset();
  }

  Future<void> _setPeriod(String? period) async {
    if (period == _period) return;
    setState(() => _period = period);
    await _refresh();
  }

  void _open(int i) => context.push('/viewer', extra: ViewerArgs(_list.items, i, loadMore: _list.loadMore));

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final maxWidth = width > 700 ? 620.0 : width;
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 60,
        title: const BrandMark(),
        actions: const [
          Padding(padding: EdgeInsets.only(right: 16), child: HazardStripes()),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: NotificationListener<ScrollNotification>(
          onNotification: (n) {
            if (n.depth == 0) _autoplay.measureSoon(); // after layout: positions are new then
            return loadMoreOnScroll(n, _list.loadMore);
          },
          // The feed stops at its end: no stretch or bounce past the last post.
          child: ScrollConfiguration(
            behavior: ScrollConfiguration.of(context).copyWith(overscroll: false),
            child: CustomScrollView(
              key: _viewportKey,
              controller: _scroll,
              physics: const AlwaysScrollableScrollPhysics(parent: ClampingScrollPhysics()),
              slivers: [
                SliverToBoxAdapter(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
                    child: Row(
                      children: [
                        for (final (value, label) in feedPeriods)
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              label: Text(label),
                              selected: _period == value,
                              onSelected: (_) => _setPeriod(value),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                SliverList.builder(
                  itemCount: _list.items.length,
                  itemBuilder: (context, i) => Center(
                    child: SizedBox(
                      width: maxWidth,
                      child: PostCard(
                        key: ValueKey(_list.items[i].id),
                        media: _list.items[i],
                        onOpen: () => _open(i),
                        onChanged: (m) => _list.items[i] = m,
                        autoplay: _autoplay,
                      ),
                    ),
                  ),
                ),
                PagedFooter(
                  loading: _list.loading,
                  error: _list.error,
                  onRetry: _list.loadMore,
                  isEmpty: _list.items.isEmpty,
                  emptyText: _period != null
                      ? 'No photos for this period.'
                      : 'Nothing here yet. Press Sync in the web app or wait for the next scan.',
                ),
                // A short gap of background after the last post.
                if (_list.done && _list.items.isNotEmpty)
                  SliverToBoxAdapter(child: SizedBox(height: 48 + MediaQuery.paddingOf(context).bottom)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
