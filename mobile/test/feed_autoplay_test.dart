import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/feed_autoplay.dart';

/// Registers itself as a feed video, like FeedVideo does.
class _Spot extends StatefulWidget {
  const _Spot(this.id, this.autoplay);
  final String id;
  final FeedAutoplay autoplay;
  @override
  State<_Spot> createState() => _SpotState();
}

class _SpotState extends State<_Spot> {
  @override
  void initState() {
    super.initState();
    widget.autoplay.register(widget.id, context);
  }

  @override
  void dispose() {
    widget.autoplay.unregister(widget.id, context);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => const SizedBox(height: 400);
}

void main() {
  group('pickAutoplay', () {
    test('plays the mostly visible video closest to the middle', () {
      expect(
        pickAutoplay([
          (id: 'a', visible: 1, fromCenter: 300),
          (id: 'b', visible: 0.9, fromCenter: 50),
          (id: 'c', visible: 0.2, fromCenter: 0),
        ], null),
        'b',
      );
    });

    test('nothing plays when no video is mostly visible', () {
      expect(pickAutoplay([(id: 'a', visible: 0.5, fromCenter: 0)], null), isNull);
    });

    test('the one playing goes on until it is mostly gone', () {
      expect(pickAutoplay([(id: 'a', visible: 0.4, fromCenter: 0)], 'a'), 'a');
      expect(pickAutoplay([(id: 'a', visible: 0.2, fromCenter: 0)], 'a'), isNull);
    });
  });

  testWidgets('scrolling moves playback to the video on screen and stops the one that left', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final autoplay = FeedAutoplay();
    addTearDown(autoplay.dispose);
    final key = GlobalKey();
    final scroll = ScrollController();
    autoplay.viewport = () {
      final box = key.currentContext!.findRenderObject()! as RenderBox;
      return box.localToGlobal(Offset.zero) & box.size;
    };
    await tester.pumpWidget(
      MaterialApp(
        home: NotificationListener<ScrollNotification>(
          onNotification: (_) {
            autoplay.measureSoon();
            return false;
          },
          child: ListView(
            key: key,
            controller: scroll,
            children: [
              _Spot('v1', autoplay),
              const SizedBox(height: 600), // a photo
              _Spot('v2', autoplay),
              const SizedBox(height: 2000),
            ],
          ),
        ),
      ),
    );
    await tester.pump();
    expect(autoplay.playing, 'v1');

    // v1 half off the top, v2 not yet on screen: v1 keeps going.
    scroll.jumpTo(200);
    await tester.pump();
    expect(autoplay.playing, 'v1');

    // Only the photo is on screen: nothing plays.
    scroll.jumpTo(390);
    await tester.pump();
    scroll.jumpTo(420);
    await tester.pump();
    expect(autoplay.playing, isNull);

    scroll.jumpTo(800);
    await tester.pump();
    expect(autoplay.playing, 'v2');

    // Covered by another screen or in the background: nothing plays.
    autoplay.suspended = true;
    expect(autoplay.playing, isNull);
    autoplay.suspended = false;
    expect(autoplay.playing, 'v2');

    // Turned off in Settings.
    FeedAutoplayPrefs.enabled.value = false;
    expect(autoplay.playing, isNull);
    FeedAutoplayPrefs.enabled.value = true;
  });
}
