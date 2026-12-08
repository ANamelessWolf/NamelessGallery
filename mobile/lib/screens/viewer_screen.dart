import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../widgets/thumb.dart';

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

  List<MediaItem> get _items => widget.args.items;

  Future<void> _onPage(int i) async {
    setState(() => _index = i);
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
              actions: [IconButton(icon: const Icon(Icons.info_outline), onPressed: () => _showInfo(m))],
            )
          : null,
      body: GestureDetector(
        onTap: () => setState(() => _chrome = !_chrome),
        onVerticalDragEnd: (d) {
          if ((d.primaryVelocity ?? 0) > 600) context.pop();
          if ((d.primaryVelocity ?? 0) < -600) _showInfo(m);
        },
        child: PageView.builder(
          controller: _pages,
          itemCount: _items.length,
          onPageChanged: _onPage,
          itemBuilder: (context, i) {
            final item = _items[i];
            return item.isVideo ? _VideoPage(media: item, active: i == _index) : _PhotoPage(media: item);
          },
        ),
      ),
    );
  }
}

class _PhotoPage extends StatelessWidget {
  const _PhotoPage({required this.media});
  final MediaItem media;

  @override
  Widget build(BuildContext context) {
    return InteractiveViewer(
      maxScale: 5,
      child: Center(
        child: Hero(
          tag: 'media-${media.id}',
          child: AspectRatio(
            aspectRatio: media.aspectRatio,
            child: MediaThumb(media: media, size: ThumbSize.large, fit: BoxFit.contain, showBadges: false),
          ),
        ),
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

class _InfoSheet extends StatelessWidget {
  const _InfoSheet({required this.media, required this.controller});
  final MediaItem media;
  final ScrollController controller;

  @override
  Widget build(BuildContext context) {
    final m = media;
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
        if (m.tags.isNotEmpty || m.people.isNotEmpty)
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
              ],
            ),
          ),
        const Divider(height: 32),
        _row('File', '${m.root}/${m.path}'),
        if (m.width != null) _row('Size', '${m.width} × ${m.height} · ${formatBytes(m.sizeBytes)}'),
        if (m.durationSec != null) _row('Duration', formatDuration(m.durationSec)),
        if (m.motionPhoto) _row('Motion photo', 'The original keeps the video'),
      ],
    );
  }

  Widget _row(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 100,
          child: Text(label, style: const TextStyle(color: Colors.grey)),
        ),
        Expanded(child: Text(value)),
      ],
    ),
  );
}
