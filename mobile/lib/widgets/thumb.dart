import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/models.dart';
import '../core/session.dart';

enum ThumbSize { small, medium, large }

/// Thumbnail with disk cache. URLs carry a content-hash version, so cached
/// files never go stale.
class MediaThumb extends StatelessWidget {
  const MediaThumb({
    super.key,
    required this.media,
    this.size = ThumbSize.small,
    this.fit = BoxFit.cover,
    this.showBadges = true,
  });

  final MediaItem media;
  final ThumbSize size;
  final BoxFit fit;
  final bool showBadges;

  String _path() => switch (size) {
    ThumbSize.small => media.thumbs.small,
    ThumbSize.medium => media.thumbs.medium,
    ThumbSize.large => media.thumbs.large,
  };

  @override
  Widget build(BuildContext context) {
    final session = context.read<Session>();
    final scheme = Theme.of(context).colorScheme;
    return Stack(
      fit: StackFit.expand,
      children: [
        CachedNetworkImage(
          imageUrl: session.resolve(_path()),
          // By path: every address of the server shares the cached image.
          cacheKey: _path(),
          httpHeaders: session.authHeaders,
          fit: fit,
          fadeInDuration: const Duration(milliseconds: 150),
          placeholder: (_, _) => ColoredBox(color: scheme.surfaceContainerHighest),
          errorWidget: (_, _, _) => ColoredBox(
            color: scheme.surfaceContainerHighest,
            child: Icon(
              media.isVideo ? Icons.movie_outlined : Icons.image_not_supported_outlined,
              color: scheme.outline,
            ),
          ),
        ),
        if (showBadges && media.isVideo)
          const Positioned(
            top: 4,
            right: 4,
            child: Icon(Icons.play_circle_fill, color: Colors.white, size: 20, shadows: [Shadow(blurRadius: 4)]),
          ),
        if (showBadges && media.favorite)
          const Positioned(
            top: 4,
            left: 4,
            child: Icon(Icons.star, color: Colors.amber, size: 16, shadows: [Shadow(blurRadius: 4)]),
          ),
        // Same content or same picture as another file: what can go, and what to keep.
        if (showBadges && media.duplicate)
          _badge('Copy', Icons.content_copy, scheme.error, scheme.onError)
        else if (showBadges && media.similar)
          _badge('Similar', Icons.photo_library_outlined, scheme.tertiary, scheme.onTertiary)
        else if (showBadges && media.hasCopies)
          _badge('Original', Icons.verified_outlined, Colors.green.shade700, Colors.white)
        else if (showBadges && media.hasSimilar)
          _badge('Best', Icons.verified_outlined, Colors.green.shade700, Colors.white),
      ],
    );
  }

  Widget _badge(String label, IconData icon, Color color, Color onColor) => Positioned(
    left: 4,
    bottom: 4,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(6)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 11, color: onColor),
          const SizedBox(width: 3),
          Text(label, style: TextStyle(fontSize: 10, color: onColor, fontWeight: FontWeight.w600)),
        ],
      ),
    ),
  );
}
