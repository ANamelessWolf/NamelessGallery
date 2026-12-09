import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../widgets/thumb.dart';

/// Categories shown as accounts.
class ProfilesScreen extends StatefulWidget {
  const ProfilesScreen({super.key});

  @override
  State<ProfilesScreen> createState() => _ProfilesScreenState();
}

class _ProfilesScreenState extends State<ProfilesScreen> {
  late Future<List<CategorySummary>> _future = context.read<ApiClient>().categories();
  /// Bumped when #NSFW / #Private visibility changes in Settings.
  late final ValueNotifier<int> _visibility = context.read<ApiClient>().visibilityVersion;

  @override
  void initState() {
    super.initState();
    _visibility.addListener(_refresh);
  }

  @override
  void dispose() {
    _visibility.removeListener(_refresh);
    super.dispose();
  }

  Future<void> _refresh() async {
    final f = context.read<ApiClient>().categories();
    setState(() => _future = f);
    await f;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Profiles')),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: FutureBuilder<List<CategorySummary>>(
          future: _future,
          builder: (context, snap) {
            if (snap.hasError) {
              return ListView(
                children: [Padding(padding: const EdgeInsets.all(32), child: Text('${snap.error}'))],
              );
            }
            if (!snap.hasData) return const Center(child: CircularProgressIndicator());
            final list = snap.data!;
            if (list.isEmpty) {
              return ListView(
                children: const [Padding(padding: EdgeInsets.all(32), child: Text('No categories yet.'))],
              );
            }
            return ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, _) => const Divider(height: 1, indent: 88),
              itemBuilder: (context, i) {
                final c = list[i];
                return ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                  leading: CircleAvatar(
                    radius: 28,
                    child: c.cover == null
                        ? Text(c.name.characters.first)
                        : ClipOval(
                            child: SizedBox.expand(child: MediaThumb(media: c.cover!, showBadges: false)),
                          ),
                  ),
                  title: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('${c.photos} photos · ${c.videos} videos · ${c.subcategories} highlights'),
                  onTap: () => context.push('/p/${Uri.encodeComponent(c.name)}'),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
