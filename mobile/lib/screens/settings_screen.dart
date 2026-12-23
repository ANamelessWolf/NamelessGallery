import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/feed_autoplay.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/hud.dart';
import '../widgets/server_picker.dart';
import 'feed_albums_screen.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final messenger = ScaffoldMessenger.of(context);
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 64,
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            HudLabel('Archive /', color: Hud.accent),
            Text('SETTINGS', style: TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 28, height: 1)),
          ],
        ),
        actions: const [Padding(padding: EdgeInsets.only(right: 16), child: HazardStripes())],
      ),
      body: ListView(
        padding: const EdgeInsets.only(bottom: 24),
        children: [
          // Read again through the new address when it changes.
          _StatusPanel(key: ValueKey('status-${session.server}')),
          const SectionHeader('Server'),
          _Group(
            children: [
                const ServerTile(),
                ListTile(
                  leading: const Icon(Icons.sync),
                  title: const Text('Sync library'),
                  subtitle: const Text('Ask the server to scan the folders for changes'),
                  onTap: () async {
                    try {
                      await context.read<ApiClient>().sync();
                      messenger.showSnackBar(const SnackBar(content: Text('Scan queued')));
                    } catch (e) {
                      messenger.showSnackBar(SnackBar(content: Text('$e')));
                    }
                  },
                ),
                ListTile(
                  leading: const Icon(Icons.cleaning_services_outlined),
                  title: const Text('Clear image cache'),
                  onTap: () async {
                    await DefaultCacheManager().emptyCache();
                    PaintingBinding.instance.imageCache.clear();
                    messenger.showSnackBar(const SnackBar(content: Text('Cache cleared')));
                  },
                ),
            ],
          ),
          const SectionHeader('Feed'),
          _Group(
            children: [
                ValueListenableBuilder(
                  valueListenable: FeedAutoplayPrefs.enabled,
                  builder: (context, on, _) => SwitchListTile(
                    secondary: const Icon(Icons.play_circle_outline),
                    title: const Text('Play videos in the feed'),
                    subtitle: const Text('Muted, while the video is on screen. Only on this device'),
                    value: on,
                    onChanged: FeedAutoplayPrefs.set,
                  ),
                ),
                ListTile(
                  leading: const Icon(Icons.dynamic_feed_outlined),
                  title: const Text('Albums in the feed'),
                  subtitle: const Text('Pick which albums the daily feed shows'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const FeedAlbumsScreen())),
                ),
            ],
          ),
          const SectionHeader('Privacy'),
          _Group(
            children: [
                // Loaded again through the new address when it changes.
                _PrivacyTiles(key: ValueKey(session.server)),
            ],
          ),
          const SectionHeader('People and device'),
          _Group(
            children: [
                ListTile(
                  leading: const Icon(Icons.people_outline),
                  title: const Text('People'),
                  subtitle: const Text('Catalog of people, linked to your Google contacts'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => context.push('/people'),
                ),
                ListTile(
                  leading: const Icon(Icons.link_off),
                  title: const Text('Unpair this device'),
                  subtitle: const Text('You will need a new QR code or the pairing secret'),
                  onTap: () async {
                    final ok = await showDialog<bool>(
                      context: context,
                      builder: (context) => AlertDialog(
                        title: const Text('Unpair?'),
                        content: const Text('This device will stop accessing the gallery until you pair it again.'),
                        actions: [
                          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
                          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Unpair')),
                        ],
                      ),
                    );
                    if (ok == true && context.mounted) {
                      await context.read<Session>().clear();
                      if (context.mounted) context.go('/setup');
                    }
                  },
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// A group of settings rows in one panel.
class _Group extends StatelessWidget {
  const _Group({required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 12),
    child: HudPanel(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          for (final (i, child) in children.indexed) ...[
            if (i > 0) const Divider(indent: 16, endIndent: 16),
            child,
          ],
        ],
      ),
    ),
  );
}

/// Whether the server answers, with its files, mode, thumbnails and last scan.
class _StatusPanel extends StatefulWidget {
  const _StatusPanel({super.key});

  @override
  State<_StatusPanel> createState() => _StatusPanelState();
}

class _StatusPanelState extends State<_StatusPanel> {
  LibraryStatus? _status;
  bool _offline = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final s = await context.read<ApiClient>().libraryStatus();
      if (mounted) {
        setState(() {
          _status = s;
          _offline = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _offline = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _status;
    final numbers = NumberFormat.decimalPattern();
    final (color, state) = _offline
        ? (Hud.danger, 'Offline')
        : s == null
        ? (Hud.muted, 'Connecting…')
        : s.scanning
        ? (Hud.accent, 'Scanning')
        : (Hud.ok, 'Online');
    Widget row(IconData icon, String label, Widget value) => Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Row(
        children: [
          Icon(icon, size: 20, color: Hud.muted),
          const SizedBox(width: 10),
          Text(label),
          const Spacer(),
          value,
        ],
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      child: HudPanel(
        onTap: _load,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                StatusDot(color: color, size: 12),
                const SizedBox(width: 12),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const HudLabel('System'),
                    Text(
                      state.toUpperCase(),
                      style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 22, letterSpacing: 1),
                    ),
                  ],
                ),
              ],
            ),
            if (s != null) ...[
              const SizedBox(height: 4),
              const Divider(),
              row(Icons.layers_outlined, 'Library', Text('${numbers.format(s.files)} files')),
              row(
                Icons.shield_outlined,
                'Mode',
                Text(s.readOnly ? 'Read-only' : 'Read-write', style: TextStyle(color: s.readOnly ? null : Hud.ok)),
              ),
              row(
                Icons.image_outlined,
                'Thumbnails',
                Text(s.pendingThumbs > 0 ? '${numbers.format(s.pendingThumbs)} pending' : 'Up to date'),
              ),
              row(
                Icons.sync,
                'Last scan',
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(s.lastScanAt == null ? 'Never' : DateFormat.MMMd().add_jm().format(s.lastScanAt!.toLocal())),
                    if (s.lastScanAt != null) ...[
                      const SizedBox(width: 6),
                      s.lastScanErrors > 0
                          ? Tooltip(
                              message: '${s.lastScanErrors} errors',
                              child: const Icon(Icons.error_outline, size: 18, color: Hud.danger),
                            )
                          : const Icon(Icons.check_circle, size: 18, color: Hud.ok),
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The #NSFW and #Private switches. Saved on the server: the web app and every device share them.
class _PrivacyTiles extends StatefulWidget {
  const _PrivacyTiles({super.key});

  @override
  State<_PrivacyTiles> createState() => _PrivacyTilesState();
}

class _PrivacyTilesState extends State<_PrivacyTiles> {
  late final ApiClient _api = context.read<ApiClient>();
  PrivacySettings? _value;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _api.privacy().then(
      (v) => mounted ? setState(() => _value = v) : null,
      onError: (Object e) => mounted ? setState(() => _error = '$e') : null,
    );
  }

  Future<void> _set({bool? showNsfw, bool? showPrivate}) async {
    setState(() => _saving = true);
    try {
      final v = await _api.setPrivacy(showNsfw: showNsfw, showPrivate: showPrivate);
      if (mounted) setState(() => _value = v);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final v = _value;
    if (v == null) {
      return ListTile(
        leading: const Icon(Icons.visibility_off_outlined),
        title: const Text('Hidden tags'),
        subtitle: Text(_error ?? 'Loading…'),
      );
    }
    return Column(
      children: [
        SwitchListTile(
          secondary: const Icon(Icons.eighteen_up_rating_outlined),
          title: const Text('Show #NSFW'),
          subtitle: const Text('Off: files tagged #NSFW are hidden everywhere'),
          value: v.showNsfw,
          onChanged: _saving ? null : (on) => _set(showNsfw: on),
        ),
        SwitchListTile(
          secondary: const Icon(Icons.lock_outline),
          title: const Text('Show #Private'),
          subtitle: const Text('Off: files tagged #Private are hidden everywhere'),
          value: v.showPrivate,
          onChanged: _saving ? null : (on) => _set(showPrivate: on),
        ),
        const Padding(
          padding: EdgeInsets.fromLTRB(72, 0, 16, 8),
          child: Text(
            'A file with both tags shows only when both are on. Shared with the web app and other devices.',
            style: TextStyle(fontSize: 12, color: Hud.muted),
          ),
        ),
      ],
    );
  }
}
