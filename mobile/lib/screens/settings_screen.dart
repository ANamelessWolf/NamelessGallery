import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/feed_autoplay.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../widgets/server_picker.dart';
import 'feed_albums_screen.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final messenger = ScaffoldMessenger.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        children: [
          const ServerTile(),
          // Loaded again through the new address when it changes.
          _PrivacyTiles(key: ValueKey(session.server)),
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
          const Divider(),
          ListTile(
            leading: const Icon(Icons.people_outline),
            title: const Text('People'),
            subtitle: const Text('Catalog of people, linked to your Google contacts'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => context.push('/people'),
          ),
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
          const Divider(),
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
            style: TextStyle(fontSize: 12),
          ),
        ),
      ],
    );
  }
}
