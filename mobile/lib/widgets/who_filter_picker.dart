import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/characters.dart';
import '../core/models.dart';
import '../core/people.dart';
import 'character_picker.dart';
import 'person_picker.dart';

/// A person or character to filter by.
typedef WhoPick = ({String name, bool character});

/// Who a search can filter by: people and characters that appear in some file
/// (count > 0), most used first, matching [query] (case-insensitive, anywhere
/// in the name) and not in [exclude] (lower-case names).
List<({String name, int count, bool character})> whoEntries(
  TagLists names, {
  String query = '',
  Set<String> exclude = const {},
}) {
  final q = query.trim().toLowerCase();
  final entries = [
    for (final p in names.people) (name: p.name, count: p.count, character: false),
    for (final c in names.characters) (name: c.name, count: c.count, character: true),
  ].where((e) => e.count > 0 && !exclude.contains(e.name.toLowerCase()) && e.name.toLowerCase().contains(q)).toList();
  entries.sort((a, b) => b.count != a.count ? b.count - a.count : a.name.toLowerCase().compareTo(b.name.toLowerCase()));
  return entries;
}

/// Picks a person or character to filter a search by, like the Edit screen's
/// person picker but only with names used in some file.
Future<WhoPick?> pickWho(BuildContext context, TagLists names, {Set<String> exclude = const {}}) =>
    showModalBottomSheet<WhoPick>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _WhoPicker(names: names, exclude: exclude),
    );

class _WhoPicker extends StatefulWidget {
  const _WhoPicker({required this.names, required this.exclude});
  final TagLists names;
  final Set<String> exclude;

  @override
  State<_WhoPicker> createState() => _WhoPickerState();
}

class _WhoPickerState extends State<_WhoPicker> {
  final _query = TextEditingController();

  /// Pictures only: contact photos and character pictures, by lower-case name.
  Map<String, Person> _people = {};
  Map<String, Character> _characters = {};

  @override
  void initState() {
    super.initState();
    final api = context.read<ApiClient>();
    api.people().then((list) {
      if (mounted) setState(() => _people = {for (final p in list) p.name.toLowerCase(): p});
    }, onError: (_) {});
    api.characters().then((list) {
      if (mounted) setState(() => _characters = {for (final c in list) c.name.toLowerCase(): c});
    }, onError: (_) {});
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final entries = whoEntries(widget.names, query: _query.text, exclude: widget.exclude);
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
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search people and characters'),
                onChanged: (_) => setState(() {}),
                onSubmitted: (_) {
                  if (entries.isNotEmpty) {
                    final e = entries.first;
                    Navigator.pop(context, (name: e.name, character: e.character));
                  }
                },
              ),
            ),
            Expanded(
              child: ListView(
                children: [
                  for (final e in entries)
                    ListTile(
                      leading: e.character
                          ? CharacterAvatar(name: e.name, imageUrl: _characters[e.name.toLowerCase()]?.imageUrl)
                          : PersonAvatar(
                              name: e.name,
                              contactId: _people[e.name.toLowerCase()]?.contact?.id,
                              avatarHash: _people[e.name.toLowerCase()]?.contact?.avatarHash,
                            ),
                      title: Text(e.name),
                      subtitle: Text(
                        [
                          e.character ? 'Character' : 'Person',
                          '${e.count} file${e.count == 1 ? '' : 's'}',
                          if (e.character) ...?_characters[e.name.toLowerCase()]?.series.take(1),
                        ].join(' · '),
                        style: TextStyle(color: muted),
                      ),
                      trailing: e.character ? const Icon(Icons.theater_comedy_outlined, size: 18) : null,
                      onTap: () => Navigator.pop(context, (name: e.name, character: e.character)),
                    ),
                  if (entries.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        _query.text.trim().isEmpty ? 'No people or characters in your photos yet.' : 'No matches.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: muted),
                      ),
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

enum SuggestionKind { tag, person, character }

typedef SearchSuggestion = ({SuggestionKind kind, String name, int count});

/// Search bar suggestions for [query]: tags, people and characters used in some
/// file that are not already filters. Names that start with the query come
/// first, then the most used. Empty for an empty query.
List<SearchSuggestion> searchSuggestions(TagLists names, String query, MediaFilters filters, {int limit = 8}) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return const [];
  Set<String> keys(List<String> l) => l.map((v) => v.toLowerCase()).toSet();
  final taken = {
    SuggestionKind.tag: keys(filters.tags),
    SuggestionKind.person: keys(filters.people),
    SuggestionKind.character: keys(filters.characters),
  };
  final all = <SearchSuggestion>[
    for (final t in names.topics) (kind: SuggestionKind.tag, name: t.name, count: t.count),
    for (final p in names.people) (kind: SuggestionKind.person, name: p.name, count: p.count),
    for (final c in names.characters) (kind: SuggestionKind.character, name: c.name, count: c.count),
  ];
  final matches = all
      .where((s) => s.count > 0 && s.name.toLowerCase().contains(q) && !taken[s.kind]!.contains(s.name.toLowerCase()))
      .toList();
  int rank(SearchSuggestion s) => s.name.toLowerCase().startsWith(q) ? 0 : 1;
  matches.sort((a, b) {
    final r = rank(a) - rank(b);
    return r != 0 ? r : b.count - a.count;
  });
  return matches.take(limit).toList();
}
