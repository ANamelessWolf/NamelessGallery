import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../core/feed_autoplay.dart';
import '../core/models.dart';
import '../core/session.dart';

/// Plays a feed post's video over its thumbnail while [FeedAutoplay] picks
/// it: muted by default, looping, cropped like the thumbnail. The player is
/// let go as soon as it stops (only one exists at a time); it resumes where
/// it stopped. Taps go through to the post, except on the sound button.
class FeedVideo extends StatefulWidget {
  const FeedVideo({super.key, required this.media, required this.autoplay});
  final MediaItem media;
  final FeedAutoplay autoplay;

  @override
  State<FeedVideo> createState() => _FeedVideoState();
}

class _FeedVideoState extends State<FeedVideo> {
  VideoPlayerController? _controller;
  bool _showing = false;

  String get _id => widget.media.id;

  @override
  void initState() {
    super.initState();
    widget.autoplay
      ..register(_id, context)
      ..addListener(_sync);
    _sync();
  }

  @override
  void didUpdateWidget(covariant FeedVideo old) {
    super.didUpdateWidget(old);
    if (old.autoplay != widget.autoplay || old.media.id != _id) {
      old.autoplay
        ..removeListener(_sync)
        ..unregister(old.media.id, context);
      widget.autoplay
        ..register(_id, context)
        ..addListener(_sync);
      _sync();
    }
  }

  @override
  void dispose() {
    widget.autoplay
      ..removeListener(_sync)
      ..unregister(_id, context);
    _stop();
    super.dispose();
  }

  void _sync() {
    if (widget.autoplay.playing == _id) {
      _start();
    } else {
      _stop();
    }
    _controller?.setVolume(widget.autoplay.muted ? 0 : 1);
    if (mounted) setState(() {});
  }

  Future<void> _start() async {
    final current = _controller;
    if (current != null) {
      if (current.value.isInitialized && !current.value.isPlaying) await current.play();
      return;
    }
    final session = context.read<Session>();
    final controller = VideoPlayerController.networkUrl(
      Uri.parse(session.resolve(widget.media.fileUrl)),
      httpHeaders: session.authHeaders,
      videoPlayerOptions: VideoPlayerOptions(mixWithOthers: true),
    );
    _controller = controller;
    try {
      await controller.initialize();
      if (_controller != controller) return; // stopped while loading
      await controller.setLooping(true);
      await controller.setVolume(widget.autoplay.muted ? 0 : 1);
      final at = widget.autoplay.positionOf(_id);
      if (at > Duration.zero && at < controller.value.duration) await controller.seekTo(at);
      if (_controller != controller) return;
      await controller.play();
      if (mounted && _controller == controller) setState(() => _showing = true);
    } catch (_) {
      if (_controller == controller) {
        _controller = null;
        controller.dispose();
        widget.autoplay.markFailed(_id);
      }
    }
  }

  void _stop() {
    final controller = _controller;
    if (controller == null) return;
    if (controller.value.isInitialized) widget.autoplay.savePosition(_id, controller.value.position);
    _controller = null;
    _showing = false;
    controller.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    if (c == null || !_showing || !c.value.isInitialized) return const SizedBox.shrink();
    final size = c.value.size;
    final muted = widget.autoplay.muted;
    return Stack(
      fit: StackFit.expand,
      children: [
        IgnorePointer(
          child: ClipRect(
            child: FittedBox(
              fit: BoxFit.cover,
              child: SizedBox(
                width: size.width > 0 ? size.width : 16,
                height: size.height > 0 ? size.height : 9,
                child: VideoPlayer(c),
              ),
            ),
          ),
        ),
        Positioned(
          right: 6,
          bottom: 6,
          child: Material(
            color: Colors.black54,
            shape: const CircleBorder(),
            child: IconButton(
              tooltip: muted ? 'Sound on' : 'Sound off',
              visualDensity: VisualDensity.compact,
              iconSize: 18,
              color: Colors.white,
              icon: Icon(muted ? Icons.volume_off : Icons.volume_up),
              onPressed: widget.autoplay.toggleMuted,
            ),
          ),
        ),
      ],
    );
  }
}
