import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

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

/// How a list of files is shown. The toggle cycles grid → bento → feed → grid.
enum GridLayout {
  grid('Grid view', Icons.grid_view),
  bento('Bento view', Icons.dashboard_outlined),
  feed('Feed view', Icons.view_agenda_outlined);

  const GridLayout(this.label, this.icon);
  final String label;
  final IconData icon;

  GridLayout get next => values[(index + 1) % values.length];

  /// Grid and bento show thumbnails (and allow selecting); feed shows posts.
  bool get isGrid => this != feed;

  /// The button that switches to the next layout (it shows that layout's icon).
  static Widget toggle({required GridLayout current, required VoidCallback onPressed}) =>
      IconButton(tooltip: current.next.label, icon: Icon(current.next.icon), onPressed: onPressed);
}

class SliverMediaGrid extends StatelessWidget {
  const SliverMediaGrid({super.key, required this.items, required this.onTap, this.selected, this.bento = false});

  final List<MediaItem> items;
  final void Function(int index) onTap;

  /// Quilted layout: big, tall and small tiles in a repeating pattern instead of equal squares.
  final bool bento;

  /// Ids picked in selection mode (a round check on every cell); null = not selecting.
  final Set<String>? selected;

  @override
  Widget build(BuildContext context) {
    return SliverLayoutBuilder(
      builder: (context, constraints) {
        final columns = gridColumns(constraints.crossAxisExtent);
        final blocks = bentoBlocks(columns);
        // Bento's big tiles take two units of a 3-unit block.
        final cell = bento
            ? constraints.crossAxisExtent / (3 * blocks) * 2
            : constraints.crossAxisExtent / columns;
        final size = thumbSizeFor(cell, MediaQuery.devicePixelRatioOf(context));
        return SliverGrid(
          gridDelegate: bento
              ? QuiltedGridDelegate(blocks: blocks, spacing: 2)
              : SliverGridDelegateWithFixedCrossAxisCount(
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

/// Bento blocks side by side: one on a phone, two on a wide tablet.
int bentoBlocks(int columns) => columns >= 5 ? 2 : 1;

/// One tile of the bento pattern, in units of a 3 × 4 block: column, row, width, height.
typedef QuiltTile = ({int col, int row, int width, int height});

/// Eight files per block: a big square, a tall tile and six small ones.
///
///   A A b
///   A A c
///   d e F
///   g h F
const List<QuiltTile> quiltPattern = [
  (col: 0, row: 0, width: 2, height: 2),
  (col: 2, row: 0, width: 1, height: 1),
  (col: 2, row: 1, width: 1, height: 1),
  (col: 0, row: 2, width: 1, height: 1),
  (col: 1, row: 2, width: 1, height: 1),
  (col: 2, row: 2, width: 1, height: 2),
  (col: 0, row: 3, width: 1, height: 1),
  (col: 1, row: 3, width: 1, height: 1),
];

const _blockColumns = 3;
const _blockRows = 4;

/// Where file [index] goes: blocks fill a band left to right, bands stack down, and every
/// other block is mirrored so the big tiles alternate sides. In units, with the band's row.
QuiltTile quiltTile(int index, int blocks) {
  final perBlock = quiltPattern.length;
  final block = index ~/ perBlock;
  final band = block ~/ blocks;
  final inBand = block % blocks;
  final t = quiltPattern[index % perBlock];
  final mirrored = (band + inBand).isOdd;
  final col = mirrored ? _blockColumns - t.col - t.width : t.col;
  return (col: inBand * _blockColumns + col, row: band * _blockRows + t.row, width: t.width, height: t.height);
}

/// Quilted (bento) grid: square units, tiles of 1×1, 2×2 and 1×2 units.
class QuiltedGridDelegate extends SliverGridDelegate {
  const QuiltedGridDelegate({required this.blocks, this.spacing = 0});
  final int blocks;
  final double spacing;

  @override
  SliverGridLayout getLayout(SliverConstraints constraints) {
    final columns = blocks * _blockColumns;
    final unit = (constraints.crossAxisExtent - spacing * (columns - 1)) / columns;
    return _QuiltedLayout(blocks: blocks, unit: unit, spacing: spacing);
  }

  @override
  bool shouldRelayout(QuiltedGridDelegate oldDelegate) =>
      oldDelegate.blocks != blocks || oldDelegate.spacing != spacing;
}

class _QuiltedLayout extends SliverGridLayout {
  const _QuiltedLayout({required this.blocks, required this.unit, required this.spacing});
  final int blocks;
  final double unit;
  final double spacing;

  int get _perBand => quiltPattern.length * blocks;
  double get _step => unit + spacing;
  double get _bandExtent => _blockRows * _step;

  @override
  SliverGridGeometry getGeometryForChildIndex(int index) {
    final t = quiltTile(index, blocks);
    return SliverGridGeometry(
      scrollOffset: t.row * _step,
      crossAxisOffset: t.col * _step,
      mainAxisExtent: t.height * unit + (t.height - 1) * spacing,
      crossAxisExtent: t.width * unit + (t.width - 1) * spacing,
    );
  }

  @override
  int getMinChildIndexForScrollOffset(double scrollOffset) =>
      _bandExtent <= 0 ? 0 : (scrollOffset / _bandExtent).floor() * _perBand;

  @override
  int getMaxChildIndexForScrollOffset(double scrollOffset) =>
      _bandExtent <= 0 ? 0 : ((scrollOffset / _bandExtent).floor() + 1) * _perBand - 1;

  @override
  double computeMaxScrollOffset(int childCount) {
    if (childCount == 0) return 0;
    var end = 0.0;
    // The last band may be partial: its lowest tile sets the end.
    for (var i = (childCount - _perBand).clamp(0, childCount); i < childCount; i++) {
      final g = getGeometryForChildIndex(i);
      if (g.trailingScrollOffset > end) end = g.trailingScrollOffset;
    }
    return end;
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
