import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/contacts_sync.dart';
import '../core/people.dart';
import '../core/session.dart';

/// Contact photo when there is one, initials otherwise.
class PersonAvatar extends StatelessWidget {
  const PersonAvatar({super.key, required this.name, this.contactId, this.avatarHash, this.radius = 18});
  final String name;
  final String? contactId;
  final String? avatarHash;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initials = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase();
    final fallback = CircleAvatar(
      radius: radius,
      backgroundColor: scheme.secondaryContainer,
      child: Text(initials, style: TextStyle(fontSize: radius * 0.8, color: scheme.onSecondaryContainer)),
    );
    if (contactId == null || avatarHash == null) return fallback;
    final session = context.read<Session>();
    return CachedNetworkImage(
      imageUrl: session.resolve(ApiClient.avatarUrl(contactId!, avatarHash!)),
      cacheKey: ApiClient.avatarUrl(contactId!, avatarHash!),
      httpHeaders: session.authHeaders,
      imageBuilder: (_, image) => CircleAvatar(radius: radius, backgroundImage: image),
      placeholder: (_, _) => fallback,
      errorWidget: (_, _, _) => fallback,
    );
  }
}

/// Picks a person from the catalog or the phone contacts, or creates one by
/// name. A contact becomes a catalog person (linked to it) when picked.
/// Returns the person's name.
Future<String?> pickPerson(BuildContext context, {Set<String> exclude = const {}}) => showModalBottomSheet<String>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => _PersonPicker(exclude: exclude),
);

class _PersonPicker extends StatefulWidget {
  const _PersonPicker({required this.exclude});
  final Set<String> exclude;

  @override
  State<_PersonPicker> createState() => _PersonPickerState();
}

class _PersonPickerState extends State<_PersonPicker> {
  final _query = TextEditingController();
  List<Person> _people = [];
  List<PhoneContact> _contacts = [];
  bool _loading = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final api = context.read<ApiClient>();
    try {
      await ContactsSync.syncIfStale(api);
      final results = await Future.wait([api.people(), api.contacts()]);
      if (!mounted) return;
      setState(() {
        _people = results[0] as List<Person>;
        _contacts = results[1] as List<PhoneContact>;
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _loading = false;
        });
      }
    }
  }

  Future<void> _pick(PickerEntry e) async {
    if (e.person != null) {
      Navigator.pop(context, e.person!.name);
      return;
    }
    await _create(e.contact!.name, contactId: e.contact!.id);
  }

  Future<void> _create(String name, {String? contactId}) async {
    setState(() => _busy = true);
    try {
      final person = await context.read<ApiClient>().createPerson(name.trim(), contactId: contactId);
      if (mounted) Navigator.pop(context, person.name);
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final query = _query.text.trim();
    final entries = pickerEntries(_people, _contacts, query, exclude: widget.exclude);
    final exact = query.isNotEmpty && entries.any((e) => e.name.toLowerCase() == query.toLowerCase());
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
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search people and contacts'),
                onChanged: (_) => setState(() {}),
                onSubmitted: (v) {
                  if (v.trim().isNotEmpty && entries.isEmpty) _create(v);
                },
              ),
            ),
            if (_busy || _loading) const LinearProgressIndicator(),
            if (_error != null) Padding(padding: const EdgeInsets.all(16), child: Text(_error!)),
            Expanded(
              child: ListView(
                children: [
                  if (query.isNotEmpty && !exact && query.contains(';') == false)
                    ListTile(
                      leading: const CircleAvatar(child: Icon(Icons.person_add_alt)),
                      title: Text('Add "$query"'),
                      subtitle: const Text('Only a name, not linked to a contact'),
                      onTap: _busy ? null : () => _create(query),
                    ),
                  for (final e in entries)
                    ListTile(
                      leading: PersonAvatar(
                        name: e.name,
                        contactId: e.person?.contact?.id ?? e.contact?.id,
                        avatarHash: e.person?.contact?.avatarHash ?? e.contact?.avatarHash,
                      ),
                      title: Text(e.name),
                      subtitle: Text(
                        e.person != null
                            ? [
                                '${e.person!.count} photo(s)',
                                if (e.person!.contact != null) 'Google contact',
                              ].join(' · ')
                            : 'Google contact',
                        style: TextStyle(color: muted),
                      ),
                      trailing: e.person == null ? const Icon(Icons.contacts_outlined, size: 18) : null,
                      onTap: _busy ? null : () => _pick(e),
                    ),
                  if (!_loading && entries.isEmpty && query.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        'No people yet. Type a name, or sync your contacts in Settings → People.',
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
