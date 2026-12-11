import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/characters.dart';
import '../core/session.dart';

/// Character picture (saved by the server, or AniList's while searching), initials otherwise.
class CharacterAvatar extends StatelessWidget {
  const CharacterAvatar({super.key, required this.name, this.imageUrl, this.radius = 20});
  final String name;

  /// Relative (server) or absolute (AniList) URL.
  final String? imageUrl;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initials = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase();
    final fallback = CircleAvatar(
      radius: radius,
      backgroundColor: scheme.tertiaryContainer,
      child: Text(initials, style: TextStyle(fontSize: radius * 0.7, color: scheme.onTertiaryContainer)),
    );
    final url = imageUrl;
    if (url == null) return fallback;
    final session = context.read<Session>();
    final remote = url.startsWith('http');
    return CachedNetworkImage(
      imageUrl: remote ? url : session.resolve(url),
      cacheKey: url,
      httpHeaders: remote ? null : session.authHeaders,
      imageBuilder: (_, image) => CircleAvatar(radius: radius, backgroundImage: image),
      placeholder: (_, _) => fallback,
      errorWidget: (_, _, _) => fallback,
    );
  }
}

/// Picks a character from the catalog, from AniList (the server saves its
/// name and picture), or creates one by name. Returns the character's name.
Future<String?> pickCharacter(BuildContext context, {Set<String> exclude = const {}}) => showModalBottomSheet<String>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => _CharacterPicker(exclude: exclude),
);

class _CharacterPicker extends StatefulWidget {
  const _CharacterPicker({required this.exclude});
  final Set<String> exclude;

  @override
  State<_CharacterPicker> createState() => _CharacterPickerState();
}

class _CharacterPickerState extends State<_CharacterPicker> {
  late final ApiClient _api = context.read<ApiClient>();
  final _query = TextEditingController();
  List<Character> _catalog = [];
  bool _loading = true;
  String? _error;

  Timer? _debounce;
  String _searched = '';
  List<AnilistResult> _anilist = [];
  bool _searching = false;
  String? _anilistError;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _api.characters().then(
      (list) {
        if (mounted) {
          setState(() {
            _catalog = list;
            _loading = false;
          });
        }
      },
      onError: (Object e) {
        if (mounted) {
          setState(() {
            _error = '$e';
            _loading = false;
          });
        }
      },
    );
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    super.dispose();
  }

  void _onQuery(String value) {
    setState(() {});
    _debounce?.cancel();
    final q = value.trim();
    if (q.length < 2) {
      setState(() {
        _anilist = [];
        _searched = '';
        _anilistError = null;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 450), () => _search(q));
  }

  Future<void> _search(String q) async {
    setState(() => _searching = true);
    try {
      final results = await _api.lookupCharacters(q);
      if (!mounted || _query.text.trim() != q) return;
      setState(() {
        _anilist = results;
        _searched = q;
        _anilistError = null;
      });
    } catch (e) {
      if (mounted) setState(() => _anilistError = '$e');
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _pickAnilist(AnilistResult r) async {
    if (r.inCatalog != null) {
      Navigator.pop(context, r.inCatalog);
      return;
    }
    setState(() => _busy = true);
    try {
      final saved = await _api.createCharacter(anilistId: r.id);
      if (mounted) Navigator.pop(context, saved.name);
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    }
  }

  void _pickName(String raw) {
    final name = raw.trim();
    if (name.isEmpty || name.contains(';')) return;
    final match = _catalog.where((c) => c.name.toLowerCase() == name.toLowerCase());
    Navigator.pop(context, match.isEmpty ? name : match.first.name);
  }

  @override
  Widget build(BuildContext context) {
    final query = _query.text.trim();
    final entries = filterCharacters(_catalog, query, exclude: widget.exclude);
    final exact = query.isNotEmpty && _catalog.any((c) => c.name.toLowerCase() == query.toLowerCase());
    // Results already listed above (your catalog) are not repeated.
    final shown = entries.map((c) => c.name.toLowerCase()).toSet();
    final fromAnilist = _anilist.where((r) => r.inCatalog == null || !shown.contains(r.inCatalog!.toLowerCase())).toList();
    final muted = Theme.of(context).colorScheme.outline;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.8,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: TextField(
                controller: _query,
                autofocus: true,
                enabled: !_busy,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  hintText: 'Search characters (yours and AniList)',
                  suffixIcon: _searching || _busy
                      ? const Padding(
                          padding: EdgeInsets.all(14),
                          child: SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                        )
                      : null,
                ),
                onChanged: _onQuery,
                onSubmitted: _pickName,
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : ListView(
                      children: [
                        if (_error != null)
                          Padding(padding: const EdgeInsets.all(16), child: Text(_error!, style: TextStyle(color: muted))),
                        for (final c in entries)
                          ListTile(
                            leading: CharacterAvatar(name: c.name, imageUrl: c.imageUrl),
                            title: Text(c.name),
                            subtitle: c.series.isEmpty ? null : Text(c.series.first, maxLines: 1, overflow: TextOverflow.ellipsis),
                            trailing: Text('${c.count}', style: TextStyle(color: muted)),
                            onTap: _busy ? null : () => Navigator.pop(context, c.name),
                          ),
                        if (entries.isEmpty && query.isEmpty && _error == null)
                          Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text('No characters yet. Type a name to search AniList.', style: TextStyle(color: muted)),
                          ),
                        if (query.length >= 2) ...[
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                            child: Text('From AniList', style: Theme.of(context).textTheme.labelLarge),
                          ),
                          if (_anilistError != null)
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                              child: Text(_anilistError!, style: TextStyle(color: muted)),
                            ),
                          if (_searched == query && fromAnilist.isEmpty && _anilistError == null)
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                              child: Text('No results', style: TextStyle(color: muted)),
                            ),
                          for (final r in fromAnilist)
                            ListTile(
                              leading: CharacterAvatar(name: r.name, imageUrl: r.imageUrl),
                              title: Text(r.name),
                              subtitle: Text(
                                [?r.nativeName, ...r.series.take(2)].join(' · '),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: r.inCatalog != null ? Icon(Icons.check, color: muted) : null,
                              onTap: _busy ? null : () => _pickAnilist(r),
                            ),
                        ],
                        if (query.isNotEmpty && !exact && !query.contains(';'))
                          ListTile(
                            leading: const Icon(Icons.add),
                            title: Text('New character "$query"'),
                            subtitle: const Text('Without AniList data'),
                            onTap: _busy ? null : () => _pickName(query),
                          ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
