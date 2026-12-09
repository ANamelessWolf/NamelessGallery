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

  group('bento order', () {
    const portrait = 0.5, landscape = 1.5, square = 1.0;

    test('the most vertical image takes the tall tile, the most square one the big tile', () {
      // Tile 0 is big (1:1), tile 5 is tall (1:2).
      final order = bentoOrder([landscape, landscape, portrait, landscape, square, landscape, landscape, landscape]);
      expect(order[0], 4);
      expect(order[5], 2);
      // The rest keep their order in the small tiles.
      expect([for (final p in [1, 2, 3, 4, 6, 7]) order[p]], [0, 1, 3, 5, 6, 7]);
    });

    test('images only move inside their block and none is lost', () {
      final ratios = [for (var i = 0; i < 21; i++) [portrait, landscape, square][i % 3]];
      final order = bentoOrder(ratios);
      expect(order.toSet().length, ratios.length);
      for (var p = 0; p < order.length; p++) {
        expect(order[p] ~/ 8, p ~/ 8);
      }
    });

    test('all square: chronological order is kept', () {
      expect(bentoOrder(List.filled(10, square)), List.generate(10, (i) => i));
    });

    test('a partial block without the tall tile only chooses the big one', () {
      expect(bentoOrder([portrait, landscape, square]), [2, 0, 1]);
    });

    test('visible share', () {
      expect(visibleShare(1.5, 1), closeTo(2 / 3, 1e-9));
      expect(visibleShare(0.5, 0.5), 1);
      expect(visibleShare(0, 1), 1);
    });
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
