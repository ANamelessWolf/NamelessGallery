import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// "Play videos in the feed" (Settings), kept on this device.
class FeedAutoplayPrefs {
  static const _key = 'feedAutoplay';
  static final enabled = ValueNotifier<bool>(true);

  static Future<void> load() async {
    try {
      enabled.value = (await SharedPreferences.getInstance()).getBool(_key) ?? true;
    } catch (_) {
      // Default: on.
    }
  }

  static Future<void> set(bool on) async {
    enabled.value = on;
    await (await SharedPreferences.getInstance()).setBool(_key, on);
  }
}

/// A video's place on screen, for [pickAutoplay].
typedef VideoSpot = ({String id, double visible, double fromCenter});

/// A video starts when at least this share of it is on screen...
const autoplayStartAt = 0.6;

/// ...and the one playing stops when less than this is left.
const autoplayStopBelow = 0.3;

/// The video to play: the one closest to the middle of the screen among those
/// mostly visible. The one playing keeps going while nothing else qualifies
/// and it is not mostly gone, so it does not flicker at the edge.
String? pickAutoplay(List<VideoSpot> spots, String? current) {
  VideoSpot? best;
  for (final s in spots) {
    if (s.visible < autoplayStartAt) continue;
    if (best == null || s.fromCenter < best.fromCenter) best = s;
  }
  if (best != null) return best.id;
  for (final s in spots) {
    if (s.id == current && s.visible >= autoplayStopBelow) return current;
  }
  return null;
}

/// Which feed video plays, muted and small, while it is on screen. One at a
/// time; none while the feed is covered by another screen, in another tab or
/// the app is in the background ([suspended]).
class FeedAutoplay extends ChangeNotifier {
  FeedAutoplay() {
    FeedAutoplayPrefs.enabled.addListener(notifyListeners);
  }

  /// The scroll view's rect on screen; set by the feed.
  Rect? Function()? viewport;

  final _videos = <String, BuildContext>{};
  final _positions = <String, Duration>{};
  final _failed = <String>{};
  String? _candidate;
  bool _suspended = false;
  bool _measureQueued = false;
  bool _disposed = false;

  /// Shared by every video of the feed: unmuting one keeps the sound on for the next.
  bool muted = true;

  String? get playing => FeedAutoplayPrefs.enabled.value && !_suspended ? _candidate : null;

  set suspended(bool value) {
    if (value == _suspended) return;
    _suspended = value;
    notifyListeners();
  }

  void toggleMuted() {
    muted = !muted;
    notifyListeners();
  }

  /// Where a video stopped, so it resumes there when scrolled back.
  Duration positionOf(String id) => _positions[id] ?? Duration.zero;
  void savePosition(String id, Duration at) => _positions[id] = at;

  /// A video that cannot be played here is not tried again.
  void markFailed(String id) {
    _failed.add(id);
    measure();
  }

  void register(String id, BuildContext context) {
    _videos[id] = context;
    measureSoon();
  }

  void unregister(String id, BuildContext context) {
    if (_videos[id] == context) _videos.remove(id);
  }

  /// After the next frame: new posts have no size yet, and while scrolling
  /// the positions change only at layout.
  void measureSoon() {
    if (_measureQueued) return;
    _measureQueued = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _measureQueued = false;
      if (!_disposed) measure();
    });
  }

  /// Looks at what is on screen now and picks the video to play.
  void measure() {
    final view = viewport?.call();
    if (view == null || view.isEmpty) return;
    final spots = <VideoSpot>[];
    _videos.forEach((id, context) {
      if (_failed.contains(id) || !context.mounted) return;
      final box = context.findRenderObject();
      if (box is! RenderBox || !box.attached || !box.hasSize || box.size.height <= 0) return;
      final rect = box.localToGlobal(Offset.zero) & box.size;
      final shown = rect.intersect(view);
      final visible = shown.isEmpty || shown.height <= 0 ? 0.0 : shown.height / rect.height;
      spots.add((id: id, visible: visible, fromCenter: (rect.center.dy - view.center.dy).abs()));
    });
    final next = pickAutoplay(spots, _candidate);
    if (next == _candidate) return;
    _candidate = next;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    FeedAutoplayPrefs.enabled.removeListener(notifyListeners);
    super.dispose();
  }
}
