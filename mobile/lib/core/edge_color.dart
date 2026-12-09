/// Background color for photos shown "fit": the average color of the photo's
/// border, so the empty space around it looks like the photo's own background.
library;

import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';

/// Average color of the outer [ring] pixels of an RGBA image (transparent
/// pixels are ignored). Null when there is nothing opaque to average.
Color? edgeColor(Uint8List rgba, int width, int height, {int ring = 2}) {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  final band = ring.clamp(1, (width < height ? width : height) ~/ 2 + 1);
  var r = 0, g = 0, b = 0, n = 0;
  for (var y = 0; y < height; y++) {
    final edgeRow = y < band || y >= height - band;
    for (var x = 0; x < width; x++) {
      if (!edgeRow && x >= band && x < width - band) {
        // Jump to the right border of this row.
        x = width - band - 1;
        continue;
      }
      final i = (y * width + x) * 4;
      if (rgba[i + 3] < 16) continue;
      r += rgba[i];
      g += rgba[i + 1];
      b += rgba[i + 2];
      n++;
    }
  }
  if (n == 0) return null;
  return Color.fromARGB(255, r ~/ n, g ~/ n, b ~/ n);
}

final _cache = <String, Color?>{};

/// Edge color of [image], decoded at 48 px wide (cached by [key]).
Future<Color?> edgeColorOf(String key, ImageProvider image) {
  if (_cache.containsKey(key)) return Future.value(_cache[key]);
  final done = Completer<Color?>();
  final stream = ResizeImage(image, width: 48, policy: ResizeImagePolicy.fit).resolve(ImageConfiguration.empty);
  late final ImageStreamListener listener;
  listener = ImageStreamListener(
    (info, _) async {
      stream.removeListener(listener);
      try {
        final data = await info.image.toByteData(format: ui.ImageByteFormat.rawRgba);
        final color = data == null ? null : edgeColor(data.buffer.asUint8List(), info.image.width, info.image.height);
        _cache[key] = color;
        if (!done.isCompleted) done.complete(color);
      } catch (_) {
        if (!done.isCompleted) done.complete(null);
      } finally {
        info.dispose();
      }
    },
    onError: (_, _) {
      stream.removeListener(listener);
      if (!done.isCompleted) done.complete(null);
    },
  );
  stream.addListener(listener);
  return done.future;
}
