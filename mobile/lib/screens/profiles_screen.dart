import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../core/albums.dart';
import '../core/api_client.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../widgets/hud.dart';
import '../widgets/thumb.dart';

/// Every category is an album: cards with cover, count, date range and
/// places, a filter by name or place, three orders and a list view.
class ProfilesScreen extends StatefulWidget {
  const ProfilesScreen({super.key});

  @override
  State<ProfilesScreen> createState() => _ProfilesScreenState();
}

class _ProfilesScreenState extends State<ProfilesScreen> {
  late Future<List<CategorySummary>> _future = context.read<ApiClient>().categories();

  /// Bumped when #NSFW / #Private visibility changes in Settings.
  late final ValueNotifier<int> _visibility = context.read<ApiClient>().visibilityVersion;

  /// Kept for the session.
  static AlbumSort _sort = AlbumSort.updated;
  static bool _cards = true;
  String _filter = '';

  static final _numbers = NumberFormat.decimalPattern();

  @override
  void initState() {
    super.initState();
    _visibility.addListener(_refresh);
  }

  @override
  void dispose() {
    _visibility.removeListener(_refresh);
    super.dispose();
  }

  Future<void> _refresh() async {
    final f = context.read<ApiClient>().categories();
    setState(() => _future = f);
    await f;
  }

  void _open(CategorySummary c) => context.push('/p/${Uri.encodeComponent(c.name)}');

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 64,
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            HudLabel('Archive /', color: Hud.accent),
            Text('ALBUMS', style: TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 28, height: 1)),
          ],
        ),
        actions: [
          PopupMenuButton<AlbumSort>(
            tooltip: 'Sort',
            icon: const Icon(Icons.sort),
            initialValue: _sort,
            onSelected: (s) => setState(() => _sort = s),
            itemBuilder: (_) => [for (final s in AlbumSort.values) PopupMenuItem(value: s, child: Text(s.label))],
          ),
          IconButton(
            tooltip: _cards ? 'List' : 'Cards',
            icon: Icon(_cards ? Icons.view_list_outlined : Icons.grid_view),
            onPressed: () => setState(() => _cards = !_cards),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: FutureBuilder<List<CategorySummary>>(
          future: _future,
          builder: (context, snap) {
            if (snap.hasError) {
              return ListView(
                children: [Padding(padding: const EdgeInsets.all(32), child: Text('${snap.error}'))],
              );
            }
            if (!snap.hasData) return const Center(child: CircularProgressIndicator());
            final all = snap.data!;
            if (all.isEmpty) {
              return ListView(
                children: const [Padding(padding: EdgeInsets.all(32), child: Text('No categories yet.'))],
              );
            }
            final list = arrangeAlbums(all, _filter, _sort);
            final total = all.fold<int>(0, (n, c) => n + c.count);
            final width = MediaQuery.sizeOf(context).width;
            final columns = _cards ? (width >= 900 ? 3 : width >= 560 ? 2 : 1) : (width >= 700 ? 2 : 1);
            // Cards: a 16:9 cover plus the name and two lines.
            final cell = (width - 24 - 12 * (columns - 1)) / columns;
            final extent = _cards ? cell * 9 / 16 + 80 : 88.0;
            return CustomScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              slivers: [
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
                    child: TextField(
                      decoration: const InputDecoration(
                        prefixIcon: Icon(Icons.search),
                        hintText: 'Filter albums or places…',
                        isDense: true,
                      ),
                      onChanged: (v) => setState(() => _filter = v),
                    ),
                  ),
                ),
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
                    child: Row(
                      children: [
                        HudLabel('Sort: ${_sort.label}'),
                        const Spacer(),
                        HudLabel('${all.length} albums / ${_numbers.format(total)} items', color: Hud.text),
                      ],
                    ),
                  ),
                ),
                if (list.isEmpty)
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(child: Text('No album matches “$_filter”.')),
                    ),
                  )
                else
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
                    sliver: SliverGrid.builder(
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: columns,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        mainAxisExtent: extent,
                      ),
                      itemCount: list.length,
                      itemBuilder: (context, i) => _cards
                          ? _AlbumCard(album: list[i], onTap: () => _open(list[i]))
                          : _AlbumRow(album: list[i], onTap: () => _open(list[i])),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

final _numberFormat = NumberFormat.decimalPattern();

/// Count of files over the cover.
class _CountBadge extends StatelessWidget {
  const _CountBadge(this.count);
  final int count;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
    decoration: BoxDecoration(
      color: const Color(0xC70A0B0E),
      borderRadius: BorderRadius.circular(6),
      border: Border.all(color: const Color(0x1FFFFFFF)),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Icon(Icons.image_outlined, size: 14, color: Hud.text),
        const SizedBox(width: 4),
        Text(
          _numberFormat.format(count),
          style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w600, fontSize: 14),
        ),
      ],
    ),
  );
}

/// Date range, then places (or highlights) under an album's name.
class _AlbumMeta extends StatelessWidget {
  const _AlbumMeta(this.album);
  final CategorySummary album;

  @override
  Widget build(BuildContext context) {
    final c = album;
    final range = formatDateRange(c.earliestAt, c.latestAt);
    const style = TextStyle(color: Hud.muted, fontSize: 12.5);
    Widget line(IconData icon, String text) => Row(
      children: [
        Icon(icon, size: 14, color: Hud.muted),
        const SizedBox(width: 5),
        Expanded(child: Text(text, style: style, maxLines: 1, overflow: TextOverflow.ellipsis)),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (range.isNotEmpty) line(Icons.calendar_today_outlined, range),
        if (c.places.isNotEmpty)
          line(Icons.place_outlined, c.places.join(', '))
        else if (c.subcategories > 0)
          line(Icons.folder_outlined, '${c.subcategories} highlights'),
      ],
    );
  }
}

class _AlbumName extends StatelessWidget {
  const _AlbumName(this.name);
  final String name;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      const SectionSlash(height: 18),
      const SizedBox(width: 8),
      Expanded(
        child: Text(
          name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 21, height: 1.1),
        ),
      ),
    ],
  );
}

class _AlbumCard extends StatelessWidget {
  const _AlbumCard({required this.album, required this.onTap});
  final CategorySummary album;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => HudPanel(
    padding: EdgeInsets.zero,
    onTap: onTap,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (album.cover != null)
                MediaThumb(media: album.cover!, size: ThumbSize.medium, showBadges: false)
              else
                const ColoredBox(color: Hud.surface2),
              Positioned(right: 8, bottom: 8, child: _CountBadge(album.count)),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _AlbumName(album.name),
              const SizedBox(height: 6),
              Padding(padding: const EdgeInsets.only(left: 2), child: _AlbumMeta(album)),
            ],
          ),
        ),
      ],
    ),
  );
}

class _AlbumRow extends StatelessWidget {
  const _AlbumRow({required this.album, required this.onTap});
  final CategorySummary album;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => HudPanel(
    padding: EdgeInsets.zero,
    onTap: onTap,
    child: Row(
      children: [
        SizedBox(
          width: 88,
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (album.cover != null)
                MediaThumb(media: album.cover!, showBadges: false)
              else
                const ColoredBox(color: Hud.surface2),
              Positioned(right: 4, bottom: 4, child: _CountBadge(album.count)),
            ],
          ),
        ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [_AlbumName(album.name), const SizedBox(height: 4), _AlbumMeta(album)],
            ),
          ),
        ),
      ],
    ),
  );
}
