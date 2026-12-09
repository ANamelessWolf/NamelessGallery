import 'package:flutter/material.dart';

import '../core/models.dart';
import 'thumb.dart';

/// Columns for the square grid: 3 on a phone in portrait, 5-6 on a tablet in landscape.
int gridColumns(double width) {
  if (width >= 1100) return 6;
  if (width >= 840) return 5;
  if (width >= 600) return 4;
  return 3;
}

/// Thumbnail size to request for a cell: 320 px on phones, 640 px on tablets.
ThumbSize thumbSizeFor(double cellWidth, double devicePixelRatio) =>
    cellWidth * devicePixelRatio > 360 ? ThumbSize.medium : ThumbSize.small;

class SliverMediaGrid extends StatelessWidget {
  const SliverMediaGrid({super.key, required this.items, required this.onTap, this.selected});

  final List<MediaItem> items;
  final void Function(int index) onTap;

  /// Ids picked in selection mode (a round check on every cell); null = not selecting.
  final Set<String>? selected;

  @override
  Widget build(BuildContext context) {
    return SliverLayoutBuilder(
      builder: (context, constraints) {
        final columns = gridColumns(constraints.crossAxisExtent);
        final cell = constraints.crossAxisExtent / columns;
        final size = thumbSizeFor(cell, MediaQuery.devicePixelRatioOf(context));
        return SliverGrid(
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: columns,
            mainAxisSpacing: 2,
            crossAxisSpacing: 2,
          ),
          delegate: SliverChildBuilderDelegate((context, i) {
            final thumb = Hero(
              tag: 'media-${items[i].id}',
              child: MediaThumb(media: items[i], size: size),
            );
            final picked = selected;
            return GestureDetector(
              onTap: () => onTap(i),
              child: picked == null ? thumb : _Selectable(selected: picked.contains(items[i].id), child: thumb),
            );
          }, childCount: items.length),
        );
      },
    );
  }
}

class _Selectable extends StatelessWidget {
  const _Selectable({required this.selected, required this.child});
  final bool selected;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Stack(
      fit: StackFit.expand,
      children: [
        AnimatedPadding(
          duration: const Duration(milliseconds: 120),
          padding: EdgeInsets.all(selected ? 8 : 0),
          child: child,
        ),
        if (selected) ColoredBox(color: scheme.primary.withValues(alpha: 0.15)),
        Positioned(
          top: 6,
          right: 6,
          child: Container(
            width: 24,
            height: 24,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: selected ? scheme.primary : Colors.black26,
              border: Border.all(color: Colors.white, width: 2),
            ),
            child: selected ? Icon(Icons.check, size: 16, color: scheme.onPrimary) : null,
          ),
        ),
      ],
    );
  }
}

/// Footer for paged lists: spinner, error with retry, or nothing.
class PagedFooter extends StatelessWidget {
  const PagedFooter({
    super.key,
    required this.loading,
    required this.error,
    required this.onRetry,
    this.emptyText,
    this.isEmpty = false,
  });

  final bool loading;
  final String? error;
  final VoidCallback onRetry;
  final String? emptyText;
  final bool isEmpty;

  @override
  Widget build(BuildContext context) {
    Widget child;
    if (loading) {
      child = const Center(
        child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator()),
      );
    } else if (error != null) {
      child = Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Text(error!, textAlign: TextAlign.center),
            TextButton(onPressed: onRetry, child: const Text('Retry')),
          ],
        ),
      );
    } else if (isEmpty && emptyText != null) {
      child = Padding(
        padding: const EdgeInsets.all(48),
        child: Text(emptyText!, textAlign: TextAlign.center),
      );
    } else {
      child = const SizedBox(height: 24);
    }
    return SliverToBoxAdapter(child: child);
  }
}

/// Calls [onEnd] when the scroll position gets near the bottom.
bool loadMoreOnScroll(ScrollNotification n, VoidCallback onEnd) {
  if (n.metrics.extentAfter < 800) onEnd();
  return false;
}
