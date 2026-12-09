import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/paged_controller.dart';
import '../widgets/media_grid.dart';
import '../widgets/thumb.dart';
import 'viewer_screen.dart';

/// Wraps longitudes into [-180, 180] and clamps latitudes (west,south,east,north).
List<double> normalizeBounds(double west, double south, double east, double north) {
  if (east - west >= 360) return [-180, south.clamp(-90, 90), 180, north.clamp(-90, 90)];
  double wrap(double lng) => ((lng + 180) % 360 + 360) % 360 - 180;
  return [wrap(west), south.clamp(-90, 90), wrap(east), north.clamp(-90, 90)];
}

/// Photos grouped by area. Clusters come from the server for the visible bounds and zoom.
class MapScreen extends StatefulWidget {
  const MapScreen({super.key});

  @override
  State<MapScreen> createState() => _MapScreenState();
}

class _MapScreenState extends State<MapScreen> {
  final _map = MapController();
  List<MapCluster> _clusters = [];
  Timer? _debounce;
  bool _loading = false;
  String? _error;

  /// Bumped when #NSFW / #Private visibility changes in Settings.
  late final ValueNotifier<int> _visibility = context.read<ApiClient>().visibilityVersion;

  /// Set once the map has a camera; clusters can be loaded from then on.
  bool _ready = false;

  void _visibilityChanged() {
    if (_ready) _schedule();
  }

  @override
  void initState() {
    super.initState();
    _visibility.addListener(_visibilityChanged);
  }

  @override
  void dispose() {
    _visibility.removeListener(_visibilityChanged);
    _debounce?.cancel();
    super.dispose();
  }

  void _schedule() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), _load);
  }

  Future<void> _load() async {
    final camera = _map.camera;
    final b = camera.visibleBounds;
    final bbox = normalizeBounds(b.west, b.south, b.east, b.north);
    setState(() => _loading = true);
    try {
      final clusters = await context.read<ApiClient>().mapClusters(bbox, camera.zoom.round());
      if (!mounted) return;
      setState(() {
        _clusters = clusters;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _onTap(MapCluster c) {
    if (c.count == 1) {
      context.push('/viewer', extra: ViewerArgs([c.cover], 0));
      return;
    }
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ClusterSheet(
        cluster: c,
        onZoom: () {
          Navigator.of(context).pop();
          final [w, s, e, n] = c.bbox;
          if (w == e && s == n) {
            _map.move(LatLng(s, w), (_map.camera.zoom + 3).clamp(2, 18));
          } else {
            _map.fitCamera(
              CameraFit.bounds(
                bounds: LatLngBounds(LatLng(s, w), LatLng(n, e)),
                padding: const EdgeInsets.all(48),
                maxZoom: 18,
              ),
            );
          }
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Map'),
        bottom: _loading
            ? const PreferredSize(preferredSize: Size.fromHeight(2), child: LinearProgressIndicator(minHeight: 2))
            : null,
      ),
      body: Stack(
        children: [
          FlutterMap(
            mapController: _map,
            options: MapOptions(
              initialCenter: const LatLng(20, -40),
              initialZoom: 2.5,
              minZoom: 2,
              maxZoom: 19,
              onMapReady: () {
                _ready = true;
                _load();
              },
              onPositionChanged: (_, hasGesture) => _schedule(),
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.namelessgallery.nameless_gallery',
              ),
              MarkerLayer(
                markers: [
                  for (final c in _clusters)
                    Marker(
                      point: LatLng(c.lat, c.lng),
                      width: c.count > 9 ? 60 : 52,
                      height: c.count > 9 ? 60 : 52,
                      child: GestureDetector(
                        onTap: () => _onTap(c),
                        child: _ClusterMarker(cluster: c),
                      ),
                    ),
                ],
              ),
              SimpleAttributionLayer(builder: (_) => const Text('© OpenStreetMap contributors')),
            ],
          ),
          if (_error != null)
            Positioned(
              top: 8,
              left: 8,
              right: 8,
              child: Card(
                child: Padding(padding: const EdgeInsets.all(12), child: Text(_error!)),
              ),
            ),
        ],
      ),
    );
  }
}

class _ClusterMarker extends StatelessWidget {
  const _ClusterMarker({required this.cluster});
  final MapCluster cluster;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Container(
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 3),
            boxShadow: const [BoxShadow(blurRadius: 6, color: Colors.black54)],
          ),
          child: ClipOval(
            child: SizedBox.expand(child: MediaThumb(media: cluster.cover, showBadges: false)),
          ),
        ),
        if (cluster.count > 1)
          Positioned(
            right: -6,
            top: -6,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(color: scheme.primary, borderRadius: BorderRadius.circular(12)),
              child: Text(
                '${cluster.count}',
                style: TextStyle(color: scheme.onPrimary, fontSize: 12, fontWeight: FontWeight.bold),
              ),
            ),
          ),
      ],
    );
  }
}

class _ClusterSheet extends StatefulWidget {
  const _ClusterSheet({required this.cluster, required this.onZoom});
  final MapCluster cluster;
  final VoidCallback onZoom;

  @override
  State<_ClusterSheet> createState() => _ClusterSheetState();
}

class _ClusterSheetState extends State<_ClusterSheet> {
  late final PagedController<MediaItem> _list = PagedController<MediaItem>((cursor) {
    const pad = 1e-6;
    final [w, s, e, n] = widget.cluster.bbox;
    return context.read<ApiClient>().media(MediaFilters(bbox: [w - pad, s - pad, e + pad, n + pad]), cursor: cursor);
  })..addListener(() => setState(() {}));

  @override
  void initState() {
    super.initState();
    _list.loadMore();
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.6,
      maxChildSize: 0.95,
      builder: (context, scroll) => NotificationListener<ScrollNotification>(
        onNotification: (n) => loadMoreOnScroll(n, _list.loadMore),
        child: CustomScrollView(
          controller: scroll,
          slivers: [
            SliverToBoxAdapter(
              child: ListTile(
                title: Text(widget.cluster.placeName ?? 'Selected area'),
                subtitle: Text('${widget.cluster.count} items'),
                trailing: TextButton.icon(
                  onPressed: widget.onZoom,
                  icon: const Icon(Icons.zoom_in),
                  label: const Text('Zoom'),
                ),
              ),
            ),
            SliverMediaGrid(
              items: _list.items,
              onTap: (i) => context.push('/viewer', extra: ViewerArgs(_list.items, i, loadMore: _list.loadMore)),
            ),
            PagedFooter(loading: _list.loading, error: _list.error, onRetry: _list.loadMore),
          ],
        ),
      ),
    );
  }
}
