import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/widgets/media_grid.dart';

/// Units covered by files [from, to) laid out with [blocks] blocks per band.
Map<(int, int), int> cover(int from, int to, int blocks) {
  final cells = <(int, int), int>{};
  for (var i = from; i < to; i++) {
    final t = quiltTile(i, blocks);
    for (var c = t.col; c < t.col + t.width; c++) {
      for (var r = t.row; r < t.row + t.height; r++) {
        expect(cells.containsKey((c, r)), isFalse, reason: 'file $i overlaps file ${cells[(c, r)]}');
        cells[(c, r)] = i;
      }
    }
  }
  return cells;
}

void main() {
  test('layout cycle: grid, bento, feed, grid', () {
    expect(GridLayout.grid.next, GridLayout.bento);
    expect(GridLayout.bento.next, GridLayout.feed);
    expect(GridLayout.feed.next, GridLayout.grid);
    expect(GridLayout.bento.isGrid, isTrue);
    expect(GridLayout.feed.isGrid, isFalse);
  });

  test('a full band fills every unit once, on a phone and on a tablet', () {
    for (final blocks in [1, 2]) {
      final perBand = quiltPattern.length * blocks;
      // Two bands: the second one is mirrored.
      final cells = cover(0, perBand * 2, blocks);
      expect(cells.length, 3 * blocks * 4 * 2);
    }
  });

  test('the big tile alternates sides', () {
    expect(quiltTile(0, 1), (col: 0, row: 0, width: 2, height: 2));
    expect(quiltTile(8, 1), (col: 1, row: 4, width: 2, height: 2));
    // Tablet: two blocks per band, mirrored like a checkerboard.
    expect(quiltTile(8, 2), (col: 4, row: 0, width: 2, height: 2));
    expect(quiltTile(16, 2), (col: 1, row: 4, width: 2, height: 2));
    expect(quiltTile(24, 2), (col: 3, row: 4, width: 2, height: 2));
  });

  test('geometry and scroll extent', () {
    final layout = const QuiltedGridDelegate(blocks: 1, spacing: 2).getLayout(
      const SliverConstraints(
        axisDirection: AxisDirection.down,
        growthDirection: GrowthDirection.forward,
        userScrollDirection: ScrollDirection.idle,
        scrollOffset: 0,
        precedingScrollExtent: 0,
        overlap: 0,
        remainingPaintExtent: 800,
        crossAxisExtent: 304, // 3 units of 100 + 2 gaps of 2
        crossAxisDirection: AxisDirection.right,
        viewportMainAxisExtent: 800,
        remainingCacheExtent: 1000,
        cacheOrigin: 0,
      ),
    );
    final big = layout.getGeometryForChildIndex(0);
    expect(big.crossAxisExtent, 202);
    expect(big.mainAxisExtent, 202);
    // One full block: 4 rows of 100 + 4 gaps; the last gap is not needed.
    expect(layout.computeMaxScrollOffset(8), 4 * 102 - 2);
    // A single file: only the big tile.
    expect(layout.computeMaxScrollOffset(1), 202);
    expect(layout.getMinChildIndexForScrollOffset(500), 8);
    expect(layout.getMaxChildIndexForScrollOffset(100), 7);
  });
}
