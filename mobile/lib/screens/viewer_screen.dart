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

  Future<void> _editDetails(MediaItem m) async {
    final ran = await Navigator.of(context).push<bool>(
      MaterialPageRoute(fullscreenDialog: true, builder: (_) => EditDetailsScreen(media: m)),
    );
    if (ran == true) await _reload(m);
  }

  Future<void> _editPhoto(MediaItem m) async {
    final created = await Navigator.of(context).push<String>(
      MaterialPageRoute(fullscreenDialog: true, builder: (_) => PhotoEditorScreen(media: m)),
    );
    if (created != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(created.isEmpty ? 'Copy saved' : 'Saved as $created')),
      );
    }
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
                IconButton(tooltip: 'Edit details', icon: const Icon(Icons.edit_outlined), onPressed: () => _editDetails(m)),
                if (!m.isVideo && m.width != null && m.height != null)
                  IconButton(tooltip: 'Crop / resize', icon: const Icon(Icons.crop), onPressed: () => _editPhoto(m)),
                IconButton(tooltip: 'Details', icon: const Icon(Icons.info_outline), onPressed: () => _showInfo(m)),
              ],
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
