import 'dart:typed_data';

import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/edge_color.dart';

/// 6x6 image: a white border (2 px) around a red center.
Uint8List framed({int alphaBorder = 255}) {
  final data = Uint8List(6 * 6 * 4);
  for (var y = 0; y < 6; y++) {
    for (var x = 0; x < 6; x++) {
      final i = (y * 6 + x) * 4;
      final border = x < 2 || x >= 4 || y < 2 || y >= 4;
      data.setAll(i, border ? [255, 255, 255, alphaBorder] : [255, 0, 0, 255]);
    }
  }
  return data;
}

void main() {
  test('averages only the border', () {
    expect(edgeColor(framed(), 6, 6), const Color(0xFFFFFFFF));
  });

  test('ignores transparent pixels and bad input', () {
    expect(edgeColor(framed(alphaBorder: 0), 6, 6), isNull);
    expect(edgeColor(Uint8List(3), 6, 6), isNull);
  });
}
