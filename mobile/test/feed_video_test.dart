import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/feed_autoplay.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/core/session.dart';
import 'package:nameless_gallery/widgets/feed_video.dart';
import 'package:provider/provider.dart';
import 'package:video_player_platform_interface/video_player_platform_interface.dart';

/// Counts players and remembers what they were told.
class CountingVideo extends VideoPlayerPlatform {
  final _events = <int, StreamController<VideoEvent>>{};
  final alive = <int>{};
  final playing = <int>{};
  final volume = <int, double>{};
  final seeks = <Duration>[];
  var _next = 0;

  @override
  Future<void> init() async {}
  @override
  Future<int?> createWithOptions(VideoCreationOptions options) async {
    final id = ++_next;
    alive.add(id);
    _events[id] = StreamController<VideoEvent>()
      ..add(VideoEvent(eventType: VideoEventType.initialized, size: const Size(1920, 1080), duration: const Duration(seconds: 30)));
    return id;
  }

  @override
  Future<int?> create(DataSource dataSource) =>
      createWithOptions(VideoCreationOptions(dataSource: dataSource, viewType: VideoViewType.textureView));
  @override
  Stream<VideoEvent> videoEventsFor(int playerId) => _events[playerId]!.stream;
  @override
  Future<void> setLooping(int playerId, bool looping) async {}
  @override
  Future<void> play(int playerId) async => playing.add(playerId);
  @override
  Future<void> pause(int playerId) async => playing.remove(playerId);
  @override
  Future<void> setVolume(int playerId, double v) async => volume[playerId] = v;
  @override
  Future<void> setPlaybackSpeed(int playerId, double speed) async {}
  @override
  Future<void> seekTo(int playerId, Duration position) async => seeks.add(position);
  @override
  Future<Duration> getPosition(int playerId) async => const Duration(seconds: 7);
  @override
  Widget buildViewWithOptions(VideoViewOptions options) => const ColoredBox(color: Colors.blue);
  @override
  Future<void> dispose(int playerId) async {
    alive.remove(playerId);
    playing.remove(playerId);
  }

  @override
  Future<void> setMixWithOthers(bool mixWithOthers) async {}
}

void main() {
  late CountingVideo video;
  late Session session;
  setUp(() async {
    video = CountingVideo();
    VideoPlayerPlatform.instance = video;
    FlutterSecureStorage.setMockInitialValues({'server': 'http://server', 'token': 't'});
    session = Session();
    await session.load();
  });

  testWidgets('a player exists only while the post plays; sound is off until asked', (tester) async {
    final media = MediaItem.fromJson({
      'id': 'v', 'type': 'video', 'root': 'Main', 'path': 'a.mp4', 'name': 'a.mp4',
      'thumbs': {'small': '/s', 'medium': '/m', 'large': '/l'}, 'fileUrl': '/f', 'width': 1920, 'height': 1080,
    });
    final autoplay = FeedAutoplay();
    addTearDown(autoplay.dispose);
    autoplay.viewport = () => const Rect.fromLTWH(0, 0, 800, 600);
    await tester.pumpWidget(
      ChangeNotifierProvider.value(
        value: session,
        child: MaterialApp(
          home: Align(
            alignment: Alignment.topLeft,
            child: SizedBox(width: 400, height: 300, child: FeedVideo(media: media, autoplay: autoplay)),
          ),
        ),
      ),
    );
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(autoplay.playing, 'v');
    expect(video.alive, hasLength(1));
    expect(video.playing, video.alive);
    expect(video.volume[video.alive.single], 0);

    await tester.tap(find.byTooltip('Sound on'));
    await tester.pump();
    expect(video.volume[video.alive.single], 1);
    expect(find.byTooltip('Sound off'), findsOneWidget);

    await tester.pump(const Duration(seconds: 1)); // the player reports its position
    // Another screen covers the feed: the player is let go.
    autoplay.suspended = true;
    // The plugin finishes letting go outside the test's fake clock.
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump();
    expect(video.alive, isEmpty);

    // Back: a new player, where the old one stopped, still with sound.
    autoplay.suspended = false;
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    expect(video.alive, hasLength(1));
    expect(video.playing, video.alive);
    expect(video.volume[video.alive.single], 1);
    expect(video.seeks, [const Duration(seconds: 7)]);
  });
}
