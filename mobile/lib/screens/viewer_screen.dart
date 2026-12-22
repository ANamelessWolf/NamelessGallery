import 'dart:math' as math;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../core/api_client.dart';
import '../core/edge_color.dart';
import '../core/format.dart';
import '../core/media_events.dart';
import '../core/models.dart';
import '../core/organize.dart';
import '../core/quick_classify.dart';
import '../core/session.dart';
import '../widgets/thumb.dart';
import 'edit_details_screen.dart';
import 'photo_editor_screen.dart';
import '../widgets/plan_flow.dart';

class ViewerArgs {
  ViewerArgs(this.items, this.index, {this.loadMore});
  final List<MediaItem> items;
  final int index;
  final Future<void> Function()? loadMore;
}

/// Swipeable full-screen viewer: zoomable photos (1600 px) and videos.
class ViewerScreen extends StatefulWidget {
  const ViewerScreen({super.key, required this.args});
  final ViewerArgs args;

  @override
  State<ViewerScreen> createState() => _ViewerScreenState();
}

class _ViewerScreenState extends State<ViewerScreen> {
  late final PageController _pages = PageController(initialPage: widget.args.index);
  late int _index = widget.args.index;
  bool _chrome = true;

  /// While a photo is zoomed, one finger pans it instead of changing page.
  bool _zoomed = false;

  // Quick one-finger vertical swipe (raw pointers, so it never competes with pinch zoom).
  final Set<int> _pointers = {};
  bool _multiTouch = false;
  Offset? _swipeStart;
  DateTime? _swipeStartAt;

  void _onPointerDown(PointerDownEvent e) {
    _pointers.add(e.pointer);
    if (_pointers.length == 1) {
      _multiTouch = false;
      _swipeStart = e.position;
      _swipeStartAt = DateTime.now();
    } else {
      _multiTouch = true;
    }
  }

  void _onPointerUp(PointerEvent e, MediaItem m) {
    _pointers.remove(e.pointer);
    if (e is! PointerUpEvent || _pointers.isNotEmpty || _multiTouch || _zoomed) return;
    final start = _swipeStart;
    final at = _swipeStartAt;
    if (start == null || at == null) return;
    final d = e.position - start;
    final fast = DateTime.now().difference(at) < const Duration(milliseconds: 400);
    if (!fast || d.dy.abs() < 100 || d.dx.abs() > d.dy.abs() / 2) return;
    if (d.dy > 0) {
      context.pop();
    } else {
      _showInfo(m);
    }
  }

  List<MediaItem> get _items => widget.args.items;

  Future<void> _onPage(int i) async {
    setState(() {
      _index = i;
      _zoomed = false;
    });
    if (i >= _items.length - 3 && widget.args.loadMore != null) {
      await widget.args.loadMore!();
      if (mounted) setState(() {});
    }
  }

  void _showInfo(MediaItem m) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.45,
        maxChildSize: 0.9,
        builder: (context, scroll) => _InfoSheet(media: m, controller: scroll),
      ),
    );
  }

  Future<void> _editDetails(MediaItem m) async {
    final ran = await Navigator.of(
      context,
    ).push<OperationState>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => EditDetailsScreen(media: m)));
    if (ran != null) await _reload(m);
  }

  Future<void> _editPhoto(MediaItem m) async {
    final created = await Navigator.of(
      context,
    ).push<String>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => PhotoEditorScreen(media: m)));
    if (created != null && mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(created.isEmpty ? 'Copy saved' : 'Saved as $created')));
    }
  }

  Future<void> _delete(MediaItem m) async {
    final api = context.read<ApiClient>();
    final op = await previewAndApply(
      context,
      title: 'Delete ${m.isVideo ? 'video' : 'photo'}?',
      applyLabel: 'Delete',
      destructive: true,
      note:
          'It is moved to the trash folder of the library, not erased. '
          'You can undo it in the web app (Organize → History).',
      request: (dryRun) => api.deleteMedia([m.id], dryRun: dryRun),
    );
    if (op == null || !op.ok || !mounted) return;
    setState(() {
      _items.removeWhere((e) => e.id == m.id);
      _zoomed = false;
      if (_index >= _items.length) _index = _items.length - 1;
    });
    // The lists behind the viewer (feed, albums, search) drop it too.
    announceDeleted([m.id]);
    if (_items.isEmpty) {
      context.pop();
      return;
    }
    if (_pages.hasClients) _pages.jumpToPage(_index);
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Moved to the trash')));
  }

  /// Fetches the item again after an edit (tags, folder and path may have changed).
  Future<void> _reload(MediaItem m) async {
    try {
      final api = context.read<ApiClient>();
      final fresh = await api.item(m.id);
      final i = _items.indexWhere((e) => e.id == m.id);
      if (i >= 0 && mounted) setState(() => _items[i] = fresh);
      // Lists below update when the viewer closes; suggestions right away.
      api.mediaEdited(m, fresh);
    } catch (_) {
      // The list keeps the old values until it is refreshed.
    }
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final m = _items[_index];
    return Scaffold(
      backgroundColor: Colors.black,
      extendBodyBehindAppBar: true,
      appBar: _chrome
          ? AppBar(
              backgroundColor: Colors.black54,
              foregroundColor: Colors.white,
              title: Text(m.category ?? 'Not sorted', overflow: TextOverflow.ellipsis),
              actions: [
                IconButton(
                  tooltip: 'Edit details',
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: () => _editDetails(m),
                ),
                if (!m.isVideo && m.width != null && m.height != null)
                  IconButton(tooltip: 'Crop / resize', icon: const Icon(Icons.crop), onPressed: () => _editPhoto(m)),
                IconButton(tooltip: 'Details', icon: const Icon(Icons.info_outline), onPressed: () => _showInfo(m)),
                IconButton(tooltip: 'Delete', icon: const Icon(Icons.delete_outline), onPressed: () => _delete(m)),
              ],
            )
          : null,
      body: Listener(
        onPointerDown: _onPointerDown,
        onPointerUp: (e) => _onPointerUp(e, m),
        onPointerCancel: (e) => _onPointerUp(e, m),
        child: GestureDetector(
          onTap: () => setState(() => _chrome = !_chrome),
          child: PageView.builder(
            controller: _pages,
            physics: _zoomed ? const NeverScrollableScrollPhysics() : null,
            itemCount: _items.length,
            onPageChanged: _onPage,
            itemBuilder: (context, i) {
              final item = _items[i];
              return item.isVideo
                  ? _VideoPage(media: item, active: i == _index, chrome: _chrome)
                  : _PhotoPage(
                      key: ValueKey(item.id),
                      media: item,
                      active: i == _index,
                      chrome: _chrome,
                      onZoomChanged: (z) {
                        if (i == _index && z != _zoomed) setState(() => _zoomed = z);
                      },
                    );
            },
          ),
        ),
      ),
    );
  }
}

/// Formats Flutter decodes everywhere; others (HEIC, DNG…) stay on the 1600 px preview.
const _decodableOriginals = {'jpg', 'jpeg', 'jpe', 'png', 'webp', 'gif', 'bmp'};

/// Zoomable photo, fitted to the screen on a background of the photo's own
/// edge color: pinch, double tap to zoom in / out, pan while zoomed.
/// Past 1.5x the original file replaces the 1600 px preview (when Flutter
/// can decode it), so details stay sharp.
/// Motion photos play their clip over the photo: Motion button or long press.
class _PhotoPage extends StatefulWidget {
  const _PhotoPage({
    super.key,
    required this.media,
    required this.active,
    required this.chrome,
    required this.onZoomChanged,
  });
  final MediaItem media;

  /// The page on screen; a motion photo's clip stops when it is not.
  final bool active;

  /// Whether the buttons are shown.
  final bool chrome;
  final ValueChanged<bool> onZoomChanged;

  @override
  State<_PhotoPage> createState() => _PhotoPageState();
}

class _PhotoPageState extends State<_PhotoPage> with SingleTickerProviderStateMixin {
  static const _doubleTapScale = 3.0;

  final _transform = TransformationController();
  late final AnimationController _animation =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 220))..addListener(
        () => _transform.value =
            _tween?.evaluate(CurvedAnimation(parent: _animation, curve: Curves.easeOut)) ?? _transform.value,
      );
  Matrix4Tween? _tween;
  Offset _doubleTapAt = Offset.zero;
  bool _zoomed = false;
  bool _original = false;

  /// Clip of a motion photo, while it loads or plays.
  VideoPlayerController? _motion;

  Future<void> _playMotion() async {
    final url = widget.media.motionUrl;
    if (url == null || _motion != null) return;
    final session = context.read<Session>();
    final motion = VideoPlayerController.networkUrl(
      Uri.parse(session.resolve(url)),
      httpHeaders: session.authHeaders,
    );
    setState(() => _motion = motion);
    try {
      await motion.initialize();
      // Stopped, or swiped away, while it loaded.
      if (!mounted || _motion != motion) return;
      motion.addListener(() {
        if (_motion != motion) return;
        if (motion.value.isCompleted) _stopMotion();
        if (motion.value.hasError) _motionFailed();
      });
      setState(() {});
      await motion.play();
    } catch (_) {
      if (mounted && _motion == motion) _motionFailed();
    }
  }

  void _motionFailed() {
    _stopMotion();
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text("Could not play this photo's video")));
  }

  /// Back to the still photo.
  void _stopMotion() {
    final motion = _motion;
    if (motion == null) return;
    setState(() => _motion = null);
    // After this frame: the player may still be on screen, or calling its listeners.
    WidgetsBinding.instance.addPostFrameCallback((_) => motion.dispose());
  }

  @override
  void didUpdateWidget(covariant _PhotoPage old) {
    super.didUpdateWidget(old);
    if (!widget.active && _motion != null) {
      final motion = _motion!;
      _motion = null;
      WidgetsBinding.instance.addPostFrameCallback((_) => motion.dispose());
    }
  }

  /// Average color of the photo's border (from the small thumbnail).
  Color? _background;

  bool get _canLoadOriginal {
    final name = widget.media.name.toLowerCase();
    final ext = name.contains('.') ? name.substring(name.lastIndexOf('.') + 1) : '';
    return _decodableOriginals.contains(ext) && widget.media.sizeBytes < 40 * 1024 * 1024;
  }

  @override
  void initState() {
    super.initState();
    _transform.addListener(_onTransform);
    final session = context.read<Session>();
    final media = widget.media;
    edgeColorOf(
      '${media.id}:${media.thumbs.small}',
      CachedNetworkImageProvider(
        session.resolve(media.thumbs.small),
        headers: session.authHeaders,
        cacheKey: media.thumbs.small,
      ),
    ).then((color) {
      if (mounted && color != null) setState(() => _background = color);
    });
  }

  @override
  void dispose() {
    _motion?.dispose();
    _transform.dispose();
    _animation.dispose();
    super.dispose();
  }

  void _onTransform() {
    final scale = _transform.value.getMaxScaleOnAxis();
    final zoomed = scale > 1.01;
    if (zoomed != _zoomed) {
      _zoomed = zoomed;
      widget.onZoomChanged(zoomed);
    }
    if (!_original && scale > 1.5 && _canLoadOriginal) setState(() => _original = true);
  }

  void _onDoubleTap() {
    final Matrix4 end;
    if (_zoomed) {
      end = Matrix4.identity();
    } else {
      final p = _doubleTapAt;
      end = Matrix4.identity()
        ..translateByDouble(-p.dx * (_doubleTapScale - 1), -p.dy * (_doubleTapScale - 1), 0, 1)
        ..scaleByDouble(_doubleTapScale, _doubleTapScale, 1, 1);
    }
    _tween = Matrix4Tween(begin: _transform.value, end: end);
    _animation.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final media = widget.media;
    final session = context.read<Session>();
    final w = media.width;
    final motion = _motion;
    final playing = motion != null && motion.value.isInitialized;
    final photo = AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      color: _background ?? Colors.black,
      child: GestureDetector(
        onDoubleTapDown: (d) => _doubleTapAt = d.localPosition,
        onDoubleTap: _onDoubleTap,
        onLongPress: media.motionUrl == null
            ? null
            : () {
                HapticFeedback.mediumImpact();
                _playMotion();
              },
        child: InteractiveViewer(
          transformationController: _transform,
          maxScale: 8,
          child: Center(
            child: Hero(
              tag: 'media-${media.id}',
              child: AspectRatio(
                aspectRatio: media.aspectRatio,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    MediaThumb(media: media, size: ThumbSize.large, fit: BoxFit.contain, showBadges: false),
                    if (_original)
                      Image(
                        image: ResizeImage.resizeIfNeeded(
                          w == null ? null : math.min(w, 4096),
                          null,
                          CachedNetworkImageProvider(
                            session.resolve(media.fileUrl),
                            headers: session.authHeaders,
                            cacheKey: media.fileUrl,
                          ),
                        ),
                        fit: BoxFit.contain,
                        gaplessPlayback: true,
                        // Keeps the preview visible until the original is decoded.
                        frameBuilder: (context, child, frame, sync) =>
                            frame == null && !sync ? const SizedBox.shrink() : child,
                        errorBuilder: (_, _, _) => const SizedBox.shrink(),
                      ),
                    if (playing)
                      ColoredBox(
                        color: _background ?? Colors.black,
                        child: Center(
                          child: AspectRatio(aspectRatio: motion.value.aspectRatio, child: VideoPlayer(motion)),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
    if (media.motionUrl == null) return photo;
    return Stack(
      fit: StackFit.expand,
      children: [
        photo,
        if (widget.chrome || motion != null)
          SafeArea(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.only(bottom: 24),
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: Colors.black54, foregroundColor: Colors.white),
                  onPressed: motion == null ? _playMotion : _stopMotion,
                  icon: motion != null && !playing
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : Icon(playing ? Icons.stop : Icons.motion_photos_on_outlined, size: 20),
                  label: Text(playing ? 'Stop' : 'Motion'),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// A video with its control bar. A tap anywhere on the video shows or hides
/// the top bar and the control bar ([chrome], toggled by the viewer), so the
/// video can be watched clean; play / pause is the bar's button.
class _VideoPage extends StatefulWidget {
  const _VideoPage({required this.media, required this.active, required this.chrome});
  final MediaItem media;
  final bool active;
  final bool chrome;

  @override
  State<_VideoPage> createState() => _VideoPageState();
}

class _VideoPageState extends State<_VideoPage> {
  VideoPlayerController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.active) _init();
  }

  @override
  void didUpdateWidget(covariant _VideoPage old) {
    super.didUpdateWidget(old);
    if (widget.active && _controller == null) _init();
    if (!widget.active) _controller?.pause();
  }

  Future<void> _init() async {
    final session = context.read<Session>();
    // Android plays HEVC natively, so the original file is used.
    final controller = VideoPlayerController.networkUrl(
      Uri.parse(session.resolve(widget.media.fileUrl)),
      httpHeaders: session.authHeaders,
    );
    _controller = controller;
    try {
      await controller.initialize();
      await controller.setLooping(true);
      if (mounted && widget.active) await controller.play();
    } catch (e) {
      _error = 'This video cannot be played on this device';
    }
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    if (_error != null) {
      return Center(
        child: Text(_error!, style: const TextStyle(color: Colors.white)),
      );
    }
    if (c == null || !c.value.isInitialized) {
      return Stack(
        fit: StackFit.expand,
        children: [
          Center(
            child: AspectRatio(
              aspectRatio: widget.media.aspectRatio,
              child: MediaThumb(media: widget.media, size: ThumbSize.large, fit: BoxFit.contain, showBadges: false),
            ),
          ),
          const Center(child: CircularProgressIndicator()),
        ],
      );
    }
    return Stack(
      alignment: Alignment.bottomCenter,
      children: [
        Center(
          child: AspectRatio(aspectRatio: c.value.aspectRatio, child: VideoPlayer(c)),
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: IgnorePointer(
            ignoring: !widget.chrome,
            child: AnimatedOpacity(
              opacity: widget.chrome ? 1 : 0,
              duration: const Duration(milliseconds: 200),
              // Taps between the controls stay on the bar instead of hiding it.
              child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: () {}, child: _VideoControls(controller: c)),
            ),
          ),
        ),
      ],
    );
  }
}

/// Play / pause, position and a timeline slider over the bottom of a video.
/// Kept clear of the system bars and gesture areas (the home swipe at the
/// bottom, the back swipe and the navigation bar at the sides in landscape),
/// and tall enough to drag without swiping to the next file.
class _VideoControls extends StatefulWidget {
  const _VideoControls({required this.controller});
  final VideoPlayerController controller;

  @override
  State<_VideoControls> createState() => _VideoControlsState();
}

class _VideoControlsState extends State<_VideoControls> {
  /// Position while the thumb is dragged (seconds); null otherwise.
  double? _dragging;
  bool _wasPlaying = false;

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final mq = MediaQuery.of(context);
    final pad = mq.viewPadding;
    final gestures = mq.systemGestureInsets;
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: [Colors.black54, Colors.transparent],
        ),
      ),
      padding: EdgeInsets.fromLTRB(
        math.max(pad.left, gestures.left) + 8,
        16,
        math.max(pad.right, gestures.right) + 8,
        math.max(pad.bottom, gestures.bottom) + 8,
      ),
      child: ValueListenableBuilder<VideoPlayerValue>(
        valueListenable: c,
        builder: (context, v, _) {
          final total = v.duration.inMilliseconds / 1000;
          final position = _dragging ?? v.position.inMilliseconds / 1000;
          final max = total > 0 ? total : 1.0;
          const text = TextStyle(color: Colors.white, fontFeatures: [FontFeature.tabularFigures()]);
          // A fixed height: a Slider takes all the height it is given.
          return SizedBox(
            height: 48,
            child: Row(
            children: [
              IconButton(
                color: Colors.white,
                tooltip: v.isPlaying ? 'Pause' : 'Play',
                icon: Icon(v.isPlaying ? Icons.pause : Icons.play_arrow),
                onPressed: () => v.isPlaying ? c.pause() : c.play(),
              ),
              Text(formatDuration(position), style: text),
              Expanded(
                child: SliderTheme(
                  data: SliderTheme.of(context).copyWith(
                    trackHeight: 3,
                    thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 8),
                    overlayShape: const RoundSliderOverlayShape(overlayRadius: 20),
                    activeTrackColor: Colors.white,
                    inactiveTrackColor: Colors.white38,
                    thumbColor: Colors.white,
                    overlayColor: Colors.white24,
                  ),
                  child: Slider(
                    value: position.clamp(0, max).toDouble(),
                    max: max,
                    onChangeStart: (value) {
                      _wasPlaying = v.isPlaying;
                      c.pause();
                      setState(() => _dragging = value);
                    },
                    onChanged: (value) => setState(() => _dragging = value),
                    onChangeEnd: (value) async {
                      await c.seekTo(Duration(milliseconds: (value * 1000).round()));
                      if (_wasPlaying) await c.play();
                      if (mounted) setState(() => _dragging = null);
                    },
                  ),
                ),
              ),
              Text(formatDuration(total), style: text),
            ],
          ),
          );
        },
      ),
    );
  }
}

class _InfoSheet extends StatefulWidget {
  const _InfoSheet({required this.media, required this.controller});
  final MediaItem media;
  final ScrollController controller;

  @override
  State<_InfoSheet> createState() => _InfoSheetState();
}

class _InfoSheetState extends State<_InfoSheet> {
  /// Details endpoint: adds the Windows path.
  MediaItem? _details;

  /// Other files with the same content (the original first); empty when there are none.
  List<({MediaItem item, bool original})> _copies = const [];

  /// Other versions of the same picture (the best first); empty when there are none.
  List<({MediaItem item, bool original})> _similar = const [];

  @override
  void initState() {
    super.initState();
    final api = context.read<ApiClient>();
    api.item(widget.media.id).then((d) {
      if (mounted) setState(() => _details = d);
    }, onError: (_) {});
    api.copies(widget.media.id).then((c) {
      if (mounted) setState(() => _copies = c);
    }, onError: (_) {});
    api.similar(widget.media.id).then((s) {
      if (mounted) setState(() => _similar = s);
    }, onError: (_) {});
    api
        .exif(widget.media.id)
        .then(
          (rows) {
            if (mounted) setState(() => _exif = rows);
          },
          onError: (Object e) {
            if (mounted) setState(() => _exifError = '$e');
          },
        );
  }

  /// Every metadata tag of the file; null while loading.
  List<({String name, String value})>? _exif;
  String? _exifError;

  Widget _exifSection(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final rows = _exif;
    Widget body;
    if (_exifError != null) {
      body = Text('Could not read the metadata: $_exifError', style: TextStyle(color: scheme.error));
    } else if (rows == null) {
      body = const Padding(
        padding: EdgeInsets.all(16),
        child: Center(child: CircularProgressIndicator()),
      );
    } else if (rows.isEmpty) {
      body = Text('No metadata', style: TextStyle(color: scheme.outline));
    } else {
      final head = theme.textTheme.labelMedium?.copyWith(color: scheme.outline);
      final small = theme.textTheme.bodySmall;
      TableRow row(Widget a, Widget b, Color? color) => TableRow(
        decoration: BoxDecoration(color: color),
        children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6), child: a),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6), child: b),
        ],
      );
      body = ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Table(
          columnWidths: const {0: FlexColumnWidth(2), 1: FlexColumnWidth(3)},
          border: TableBorder(
            horizontalInside: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.4)),
            verticalInside: BorderSide(color: scheme.outlineVariant.withValues(alpha: 0.4)),
          ),
          children: [
            row(Text('Property', style: head), Text('Value', style: head), scheme.surfaceContainerHighest),
            for (var i = 0; i < rows.length; i++)
              row(
                Text(rows[i].name, style: small?.copyWith(color: scheme.onSurfaceVariant)),
                SelectableText(rows[i].value, style: small),
                i.isOdd ? scheme.surfaceContainerHigh.withValues(alpha: 0.5) : null,
              ),
          ],
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Divider(height: 32),
        Text(rows == null ? 'Metadata' : 'Metadata (${rows.length})', style: theme.textTheme.titleSmall),
        const SizedBox(height: 8),
        body,
      ],
    );
  }

  /// Closes the sheet and opens one copy in a viewer of its own.
  void _openCopy(BuildContext context, MediaItem item) {
    final router = GoRouter.of(context);
    Navigator.of(context).pop();
    router.push('/viewer', extra: ViewerArgs([item], 0));
  }

  Widget _copiesSection(BuildContext context, MediaItem m) => _versionsSection(
    context,
    _copies,
    title: (_details ?? m).duplicate ? 'This file is a copy' : 'This file is the original',
    subtitle: 'Same content in ${_copies.length} other ${_copies.length == 1 ? 'file' : 'files'}:',
    originalLabel: 'Original',
    otherLabel: 'Copy',
  );

  Widget _similarSection(BuildContext context) => _versionsSection(
    context,
    _similar,
    // The best one is listed only when this is not it.
    title: _similar.any((s) => s.original) ? 'There is a better version' : 'This is the best version',
    subtitle: 'Same picture in ${_similar.length} other ${_similar.length == 1 ? 'file' : 'files'}:',
    originalLabel: 'Best',
    otherLabel: 'Similar',
    details: (s) => '${s.width} × ${s.height} · ${formatBytes(s.sizeBytes)}',
  );

  Widget _versionsSection(
    BuildContext context,
    List<({MediaItem item, bool original})> versions, {
    required String title,
    required String subtitle,
    required String originalLabel,
    required String otherLabel,
    String Function(MediaItem item)? details,
  }) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    String folder(MediaItem c) {
      final i = c.path.lastIndexOf('/');
      return i < 0 ? c.root : '${c.root}/${c.path.substring(0, i)}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Divider(height: 32),
        Text(title, style: theme.textTheme.titleSmall),
        Text(subtitle, style: TextStyle(color: scheme.outline)),
        const SizedBox(height: 4),
        for (final c in versions)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: SizedBox(width: 48, height: 48, child: MediaThumb(media: c.item, showBadges: false)),
            ),
            title: Text(folder(c.item), maxLines: 2, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              details == null ? c.item.name : '${c.item.name}\n${details(c.item)}',
              maxLines: details == null ? 1 : 2,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: c.original
                ? Chip(
                    label: Text(originalLabel),
                    visualDensity: VisualDensity.compact,
                    backgroundColor: scheme.primaryContainer,
                  )
                : Chip(label: Text(otherLabel), visualDensity: VisualDensity.compact),
            onTap: () => _openCopy(context, c.item),
          ),
      ],
    );
  }

  /// Closes the sheet and opens the name's search results over the viewer.
  void _search(BuildContext context, QuickKind kind, String name) {
    final router = GoRouter.of(context);
    Navigator.of(context).pop();
    router.push(searchLink(kind, name));
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.media;
    final controller = widget.controller;
    final windowsPath = _details?.windowsPath;
    final muted = Theme.of(context).colorScheme.outline;
    return ListView(
      controller: controller,
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      children: [
        if (m.category != null)
          InkWell(
            onTap: () {
              Navigator.of(context).pop();
              context.push('/p/${Uri.encodeComponent(m.category!)}');
            },
            child: Text([m.category, ?m.subcategory].join(' · '), style: Theme.of(context).textTheme.titleMedium),
          ),
        const SizedBox(height: 4),
        Text(formatTakenAt(m), style: TextStyle(color: muted)),
        if (m.placeName != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('📍 ${m.placeName}')),
        if (m.description != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(m.description!)),
        if (m.tags.isNotEmpty || m.people.isNotEmpty || m.characters.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final t in m.tags)
                  ActionChip(label: Text('#$t'), onPressed: () => _search(context, QuickKind.tag, t)),
                for (final p in m.people)
                  ActionChip(
                    avatar: const Icon(Icons.person_outline, size: 16),
                    label: Text(p),
                    onPressed: () => _search(context, QuickKind.person, p),
                  ),
                for (final c in m.characters)
                  ActionChip(
                    avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                    label: Text(c),
                    onPressed: () => _search(context, QuickKind.character, c),
                  ),
              ],
            ),
          ),
        const Divider(height: 32),
        _row('File', '${m.root}/${m.path}'),
        if (windowsPath != null)
          _row(
            'Windows Path',
            windowsPath,
            onTap: () {
              Clipboard.setData(ClipboardData(text: windowsPath));
              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Path copied')));
            },
          ),
        if (m.width != null) _row('Size', '${m.width} × ${m.height} · ${formatBytes(m.sizeBytes)}'),
        if (m.durationSec != null) _row('Duration', formatDuration(m.durationSec)),
        if (m.motionPhoto) _row('Motion photo', 'Yes (its video is inside the file)'),
        if (_copies.isNotEmpty) _copiesSection(context, m),
        if (_similar.isNotEmpty) _similarSection(context),
        _exifSection(context),
      ],
    );
  }

  Widget _row(String label, String value, {VoidCallback? onTap}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 110,
          child: Text(label, style: const TextStyle(color: Colors.grey)),
        ),
        Expanded(child: SelectableText(value)),
        if (onTap != null)
          IconButton(
            tooltip: 'Copy',
            visualDensity: VisualDensity.compact,
            icon: const Icon(Icons.copy, size: 18),
            onPressed: onTap,
          ),
      ],
    ),
  );
}
