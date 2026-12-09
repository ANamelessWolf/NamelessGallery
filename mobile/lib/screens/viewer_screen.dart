import 'dart:math' as math;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../core/api_client.dart';
import '../core/format.dart';
import '../core/models.dart';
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
    ).push<bool>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => EditDetailsScreen(media: m)));
    if (ran == true) await _reload(m);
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
      final fresh = await context.read<ApiClient>().item(m.id);
      final i = _items.indexWhere((e) => e.id == m.id);
      if (i >= 0 && mounted) setState(() => _items[i] = fresh);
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
                  ? _VideoPage(media: item, active: i == _index)
                  : _PhotoPage(
                      key: ValueKey(item.id),
                      media: item,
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

/// Zoomable photo. It opens filling the screen, centered (cropping what does
/// not fit); double tap switches between that and the whole photo fitted to
/// the screen. Pinch zooms further, and past 1.5x the original file replaces
/// the 1600 px preview (when Flutter can decode it), so details stay sharp.
class _PhotoPage extends StatefulWidget {
  const _PhotoPage({super.key, required this.media, required this.onZoomChanged});
  final MediaItem media;
  final ValueChanged<bool> onZoomChanged;

  @override
  State<_PhotoPage> createState() => _PhotoPageState();
}

class _PhotoPageState extends State<_PhotoPage> with SingleTickerProviderStateMixin {
  /// Double tap on a photo with the screen's shape (fill = fit) zooms in this much.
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

  /// Viewport the fill transform was computed for.
  Size? _viewport;

  /// Scale that makes the fitted photo cover the viewport (1 = same shape).
  double _fillScale = 1;

  bool get _canLoadOriginal {
    final name = widget.media.name.toLowerCase();
    final ext = name.contains('.') ? name.substring(name.lastIndexOf('.') + 1) : '';
    return _decodableOriginals.contains(ext) && widget.media.sizeBytes < 40 * 1024 * 1024;
  }

  @override
  void initState() {
    super.initState();
    _transform.addListener(_onTransform);
  }

  @override
  void dispose() {
    _transform.dispose();
    _animation.dispose();
    super.dispose();
  }

  /// Centered "cover": scales the fitted photo until it fills the viewport.
  Matrix4 _fillMatrix(Size v) {
    final ar = widget.media.aspectRatio;
    final viewAr = v.width / v.height;
    _fillScale = viewAr > ar ? viewAr / ar : ar / viewAr;
    final s = _fillScale;
    return Matrix4.identity()
      ..translateByDouble((1 - s) * v.width / 2, (1 - s) * v.height / 2, 0, 1)
      ..scaleByDouble(s, s, 1, 1);
  }

  void _onTransform() {
    final scale = _transform.value.getMaxScaleOnAxis();
    // Fill and fit both let one finger change page; only a closer zoom pans.
    final zoomed = scale > _fillScale + 0.01;
    if (zoomed != _zoomed) {
      _zoomed = zoomed;
      widget.onZoomChanged(zoomed);
    }
    if (!_original && scale > 1.5 && _canLoadOriginal) {
      _original = true;
      // The fill transform is applied during layout, where setState is not allowed.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() {});
      });
    }
  }

  void _onDoubleTap() {
    final v = _viewport;
    if (v == null) return;
    final scale = _transform.value.getMaxScaleOnAxis();
    final atFit = (scale - 1).abs() < 0.01;
    final Matrix4 end;
    if (!atFit) {
      end = Matrix4.identity();
    } else if (_fillScale > 1.05) {
      end = _fillMatrix(v);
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
    return GestureDetector(
      onDoubleTapDown: (d) => _doubleTapAt = d.localPosition,
      onDoubleTap: _onDoubleTap,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final size = constraints.biggest;
          if (size != _viewport && size.width > 0 && size.height > 0) {
            // First layout or rotation: start (again) filling the screen.
            _viewport = size;
            _animation.stop();
            _transform.value = _fillMatrix(size);
          }
          return InteractiveViewer(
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
                            CachedNetworkImageProvider(session.resolve(media.fileUrl), headers: session.authHeaders),
                          ),
                          fit: BoxFit.contain,
                          gaplessPlayback: true,
                          // Keeps the preview visible until the original is decoded.
                          frameBuilder: (context, child, frame, sync) =>
                              frame == null && !sync ? const SizedBox.shrink() : child,
                          errorBuilder: (_, _, _) => const SizedBox.shrink(),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _VideoPage extends StatefulWidget {
  const _VideoPage({required this.media, required this.active});
  final MediaItem media;
  final bool active;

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
          child: AspectRatio(
            aspectRatio: c.value.aspectRatio,
            child: GestureDetector(
              onTap: () => setState(() => c.value.isPlaying ? c.pause() : c.play()),
              child: VideoPlayer(c),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
          child: VideoProgressIndicator(c, allowScrubbing: true, padding: const EdgeInsets.symmetric(vertical: 12)),
        ),
      ],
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

  @override
  void initState() {
    super.initState();
    context.read<ApiClient>().item(widget.media.id).then((d) {
      if (mounted) setState(() => _details = d);
    }, onError: (_) {});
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
                  ActionChip(
                    label: Text('#$t'),
                    onPressed: () {
                      Navigator.of(context).pop();
                      context.go('/search?tags=${Uri.encodeComponent(t)}');
                    },
                  ),
                for (final p in m.people)
                  ActionChip(
                    avatar: const Icon(Icons.person_outline, size: 16),
                    label: Text(p),
                    onPressed: () {
                      Navigator.of(context).pop();
                      context.go('/search?person=${Uri.encodeComponent(p)}');
                    },
                  ),
                for (final c in m.characters)
                  ActionChip(
                    avatar: const Icon(Icons.theater_comedy_outlined, size: 16),
                    label: Text(c),
                    onPressed: () {
                      Navigator.of(context).pop();
                      context.go('/search?character=${Uri.encodeComponent(c)}');
                    },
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
        if (m.motionPhoto) _row('Motion photo', 'The original keeps the video'),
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
