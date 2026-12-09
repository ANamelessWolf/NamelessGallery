import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';

/// Picks a character from the catalog (most used first) or creates one by
/// name: it joins the catalog once the edit is saved. Returns the name.
Future<String?> pickCharacter(BuildContext context, {Set<String> exclude = const {}}) => showModalBottomSheet<String>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => _CharacterPicker(exclude: exclude),
);

/// Catalog entries matching [query] (case-insensitive), without [exclude].
List<NameCount> filterCharacters(List<NameCount> all, String query, {Set<String> exclude = const {}}) {
  final q = query.trim().toLowerCase();
  final skip = exclude.map((e) => e.toLowerCase()).toSet();
  return all
      .where((c) => !skip.contains(c.name.toLowerCase()) && (q.isEmpty || c.name.toLowerCase().contains(q)))
      .toList();
}

class _CharacterPicker extends StatefulWidget {
  const _CharacterPicker({required this.exclude});
  final Set<String> exclude;

  @override
  State<_CharacterPicker> createState() => _CharacterPickerState();
}

class _CharacterPickerState extends State<_CharacterPicker> {
  final _query = TextEditingController();
  List<NameCount> _characters = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    context.read<ApiClient>().tags().then(
      (t) {
        if (mounted) {
          setState(() {
            _characters = t.characters;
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
    _query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final query = _query.text.trim();
    final entries = filterCharacters(_characters, query, exclude: widget.exclude);
    final exact = query.isNotEmpty && _characters.any((c) => c.name.toLowerCase() == query.toLowerCase());
    final muted = Theme.of(context).colorScheme.outline;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.75,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: TextField(
                controller: _query,
                autofocus: true,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search characters'),
                onChanged: (_) => setState(() {}),
                onSubmitted: (v) {
                  final name = v.trim();
                  if (name.isEmpty || name.contains(';')) return;
                  final match = _characters.where((c) => c.name.toLowerCase() == name.toLowerCase());
                  Navigator.pop(context, match.isEmpty ? name : match.first.name);
                },
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : ListView(
                      children: [
                        if (_error != null)
                          Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text(_error!, style: TextStyle(color: muted)),
                          ),
                        if (query.isNotEmpty && !exact && !query.contains(';'))
                          ListTile(
                            leading: const Icon(Icons.add),
                            title: Text('New character "$query"'),
                            onTap: () => Navigator.pop(context, query),
                          ),
                        for (final c in entries)
                          ListTile(
                            leading: const Icon(Icons.theater_comedy_outlined),
                            title: Text(c.name),
                            trailing: Text('${c.count}', style: TextStyle(color: muted)),
                            onTap: () => Navigator.pop(context, c.name),
                          ),
                        if (entries.isEmpty && query.isEmpty && _error == null)
                          Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text('No characters yet. Type a name to add one.', style: TextStyle(color: muted)),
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
