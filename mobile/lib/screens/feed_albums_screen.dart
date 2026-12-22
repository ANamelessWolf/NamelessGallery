import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';

/// Which albums the daily feed shows. Every switch is saved right away on the
/// server (shared with the web app); new albums are in the feed until turned off.
class FeedAlbumsScreen extends StatefulWidget {
  const FeedAlbumsScreen({super.key});

  @override
  State<FeedAlbumsScreen> createState() => _FeedAlbumsScreenState();
}

class _FeedAlbumsScreenState extends State<FeedAlbumsScreen> {
  late final ApiClient _api = context.read<ApiClient>();
  List<CategorySummary>? _albums;
  List<String> _hidden = [];
  bool _saving = false;
  bool _changed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    // The feed loads again with the new albums.
    if (_changed) _api.reloadScreens();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final results = await Future.wait([_api.categories(), _api.feedHiddenAlbums()]);
      if (!mounted) return;
      setState(() {
        _albums = results[0] as List<CategorySummary>;
        _hidden = results[1] as List<String>;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  bool _inFeed(String album) => !_hidden.any((h) => h.toLowerCase() == album.toLowerCase());

  Future<void> _save(List<String> hidden) async {
    final before = _hidden;
    setState(() {
      _hidden = hidden;
      _saving = true;
    });
    try {
      final saved = await _api.setFeedHiddenAlbums(hidden);
      _changed = true;
      if (mounted) setState(() => _hidden = saved);
    } catch (e) {
      if (mounted) {
        setState(() => _hidden = before);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _toggle(String album, bool on) {
    final others = _hidden.where((h) => h.toLowerCase() != album.toLowerCase()).toList();
    _save(on ? others : [...others, album]);
  }

  @override
  Widget build(BuildContext context) {
    final albums = _albums;
    final muted = Theme.of(context).colorScheme.outline;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Albums in the feed'),
        actions: [
          if (albums != null) ...[
            TextButton(onPressed: _saving ? null : () => _save([]), child: const Text('All')),
            TextButton(onPressed: _saving ? null : () => _save([for (final a in albums) a.name]), child: const Text('None')),
          ],
        ],
      ),
      body: albums == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : ListView(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: Text(
                    'The daily feed shows the albums that are on. New albums are on until you turn them off. '
                    'Albums that are off still show in Albums and search. Shared with the web app.',
                    style: TextStyle(color: muted, fontSize: 12),
                  ),
                ),
                if (_saving) const LinearProgressIndicator(),
                for (final a in albums)
                  SwitchListTile(
                    title: Text(a.name),
                    subtitle: Text('${a.count} file${a.count == 1 ? '' : 's'}'),
                    value: _inFeed(a.name),
                    onChanged: _saving ? null : (on) => _toggle(a.name, on),
                  ),
              ],
            ),
    );
  }
}
