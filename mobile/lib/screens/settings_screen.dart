import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/session.dart';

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
          ListTile(
            leading: const Icon(Icons.dns_outlined),
            title: const Text('Server'),
            subtitle: Text(session.server ?? '—'),
          ),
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
