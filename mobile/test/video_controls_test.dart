import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/api_client.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/core/session.dart';
import 'package:nameless_gallery/screens/viewer_screen.dart';
import 'package:provider/provider.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart';

class FakeVideo extends VideoPlayerPlatform {
  final _events = StreamController<VideoEvent>();
  @override
  Future<void> init() async {}
  @override
  Future<int?> createWithOptions(VideoCreationOptions options) async {
    _events.add(VideoEvent(eventType: VideoEventType.initialized, size: const Size(1920, 1080), duration: const Duration(seconds: 30)));
    return 1;
  }
  @override
  Future<int?> create(DataSource dataSource) => createWithOptions(VideoCreationOptions(dataSource: dataSource, viewType: VideoViewType.textureView));
  @override
  Stream<VideoEvent> videoEventsFor(int playerId) => _events.stream;
  @override
  Future<void> setLooping(int playerId, bool looping) async {}
  @override
  Future<void> play(int playerId) async {}
  @override
  Future<void> pause(int playerId) async {}
  @override
  Future<void> setVolume(int playerId, double volume) async {}
  @override
  Future<void> setPlaybackSpeed(int playerId, double speed) async {}
  @override
  Future<void> seekTo(int playerId, Duration position) async {}
  @override
  Future<Duration> getPosition(int playerId) async => Duration.zero;
  @override
  Widget buildViewWithOptions(VideoViewOptions options) => const ColoredBox(color: Colors.blue);
  @override
  Future<void> dispose(int playerId) async {}
  @override
  Future<void> setMixWithOthers(bool mixWithOthers) async {}
}

void main() {
  late Session session;
  setUp(() async {
    VideoPlayerPlatform.instance = FakeVideo();
    FlutterSecureStorage.setMockInitialValues({'server': 'http://server', 'token': 't'});
    session = Session();
    await session.load();
  });

  /// Shows a 16:9 video on a screen of [size] (logical pixels) and returns
  /// where the timeline slider is.
  Future<Rect> sliderOn(WidgetTester tester, Size size, {double bottomBar = 0, double sideGestures = 0}) async {
    tester.view.devicePixelRatio = 2;
    tester.view.physicalSize = size * 2;
    tester.view.padding = FakeViewPadding(top: 48, bottom: bottomBar * 2);
    tester.view.viewPadding = FakeViewPadding(top: 48, bottom: bottomBar * 2);
    tester.view.systemGestureInsets = FakeViewPadding(left: sideGestures * 2, right: sideGestures * 2, bottom: 64);
    addTearDown(tester.view.reset);
    final item = MediaItem.fromJson({
      'id': 'v', 'type': 'video', 'root': 'Main', 'path': 'a.mp4', 'name': 'a.mp4',
      'thumbs': {'small': '/s', 'medium': '/m', 'large': '/l'}, 'fileUrl': '/f', 'width': 1920, 'height': 1080,
    });
    await tester.pumpWidget(
      MultiProvider(
        providers: [ChangeNotifierProvider.value(value: session), Provider(create: (_) => ApiClient(session))],
        child: MaterialApp(home: ViewerScreen(args: ViewerArgs([item], 0))),
      ),
    );
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    return tester.getRect(find.byType(Slider));
  }

  testWidgets('the timeline sits at the bottom, above the system bar, on a landscape tablet', (tester) async {
    final r = await sliderOn(tester, const Size(1280, 800), bottomBar: 48, sideGestures: 30);
    expect(r.height, lessThanOrEqualTo(48));
    expect(r.bottom, lessThanOrEqualTo(800 - 48));
    expect(r.bottom, greaterThan(800 - 120));
    expect(r.left, greaterThan(30));
    expect(r.right, lessThan(1280 - 30));
  });

  testWidgets('the timeline sits at the bottom on a portrait phone', (tester) async {
    final r = await sliderOn(tester, const Size(412, 915), bottomBar: 24);
    expect(r.height, lessThanOrEqualTo(48));
    expect(r.bottom, lessThanOrEqualTo(915 - 24));
    expect(r.bottom, greaterThan(915 - 100));
  });

  testWidgets('a tap on the video hides the bars and another tap shows them', (tester) async {
    await sliderOn(tester, const Size(1280, 800), bottomBar: 48);
    double opacity() => tester.widget<AnimatedOpacity>(find.ancestor(of: find.byType(Slider), matching: find.byType(AnimatedOpacity))).opacity;
    expect(find.byType(AppBar), findsOneWidget);
    expect(opacity(), 1);

    await tester.tapAt(const Offset(640, 300));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(AppBar), findsNothing);
    expect(opacity(), 0);

    await tester.tapAt(const Offset(640, 300));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(AppBar), findsOneWidget);
    expect(opacity(), 1);
  });
}
