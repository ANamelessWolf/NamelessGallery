import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../widgets/media_grid.dart';
import '../widgets/thumb.dart';
import 'viewer_screen.dart';

/// Feed filters: this week / this month (in any year) and this year.
const feedPeriods = <(String?, String)>[(null, 'All'), ('week', 'This week'), ('month', 'This month'), ('year', 'This year')];

/// Instagram-like feed: one post per item, shuffled by a session seed.
class FeedScreen extends StatefulWidget {
  const FeedScreen({super.key});

  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen> {
  String? _seed;
  String? _period;
  late final PagedController<MediaItem> _list = PagedController(_fetch)..addListener(_changed);

  Future<PageResult<MediaItem>> _fetch(String? cursor) async {
    final page = await context.read<ApiClient>().feed(seed: _seed, cursor: cursor, period: _period);
    _seed = page.seed;
    return page;
  }

  void _changed() => setState(() {});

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

  Future<void> _refresh() async {
    _seed = null; // new shuffle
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
      appBar: AppBar(title: const Text('NamelessGallery')),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: NotificationListener<ScrollNotification>(
          onNotification: (n) => loadMoreOnScroll(n, _list.loadMore),
          child: CustomScrollView(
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
                    child: _Post(media: _list.items[i], onOpen: () => _open(i)),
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
            ],
          ),
        ),
      ),
    );
  }
}

class _Post extends StatelessWidget {
  const _Post({required this.media, required this.onOpen});
  final MediaItem media;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final m = media;
    final muted = Theme.of(context).colorScheme.outline;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ListTile(
            dense: true,
            title: Text(m.category ?? 'Not sorted', style: const TextStyle(fontWeight: FontWeight.w600)),
            subtitle: m.subcategory != null ? Text(m.subcategory!) : null,
            trailing: Text(formatTakenAt(m, withTime: false), style: TextStyle(color: muted, fontSize: 12)),
            onTap: m.category == null ? null : () => context.push('/p/${Uri.encodeComponent(m.category!)}'),
          ),
          GestureDetector(
            onTap: onOpen,
            child: AspectRatio(
              aspectRatio: m.aspectRatio.clamp(0.8, 1.91),
              child: Hero(
                tag: 'media-${m.id}',
                child: MediaThumb(media: m, size: ThumbSize.large),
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
                if (m.tags.isNotEmpty || m.people.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      [...m.tags.map((t) => '#$t'), ...m.people].join('  '),
                      style: TextStyle(color: Theme.of(context).colorScheme.primary),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
