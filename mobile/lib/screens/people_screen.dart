import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/contacts_sync.dart';
import '../core/people.dart';
import '../core/quick_classify.dart';
import '../widgets/person_picker.dart';
import '../widgets/plan_flow.dart';

/// People catalog: every person, its Google contact, and renames to review.
class PeopleScreen extends StatefulWidget {
  const PeopleScreen({super.key});

  @override
  State<PeopleScreen> createState() => _PeopleScreenState();
}

class _PeopleScreenState extends State<PeopleScreen> {
  List<Person>? _people;
  List<PhoneContact> _contacts = [];
  DateTime? _lastSync;
  bool _syncing = false;
  String? _error;

  ApiClient get _api => context.read<ApiClient>();

  @override
  void initState() {
    super.initState();
    _load();
    ContactsSync.syncIfStale(_api).then((_) => _load());
  }

  Future<void> _load() async {
    try {
      final results = await Future.wait([_api.people(), _api.contacts(), ContactsSync.lastSync()]);
      if (!mounted) return;
      setState(() {
        _people = results[0] as List<Person>;
        _contacts = results[1] as List<PhoneContact>;
        _lastSync = results[2] as DateTime?;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  Future<void> _sync() async {
    final messenger = ScaffoldMessenger.of(context);
    if (!await ContactsSync.hasPermission() && !await ContactsSync.requestPermission()) {
      messenger.showSnackBar(const SnackBar(content: Text('Contacts permission denied')));
      return;
    }
    setState(() => _syncing = true);
    try {
      final r = await ContactsSync.run(_api);
      messenger.showSnackBar(
        SnackBar(content: Text('${r.contacts} contacts synced${r.linked > 0 ? ' · ${r.linked} people linked by name' : ''}')),
      );
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('$e')));
    }
    if (mounted) setState(() => _syncing = false);
    await _load();
  }

  Future<void> _addPerson() async {
    final name = await pickPerson(context, exclude: {for (final p in _people ?? <Person>[]) p.name});
    if (name != null) await _load();
  }

  Future<void> _link(Person p) async {
    final contact = await showModalBottomSheet<PhoneContact>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ContactChooser(contacts: _contacts.where((c) => c.personKey == null).toList()),
    );
    if (contact == null) return;
    await _run(() => _api.linkPerson(p.key, contact.id));
  }

  Future<void> _rename(Person p, String to) async {
    if (p.count == 0) {
      // Nothing to rewrite: the catalog entry is renamed right away.
      await _run(() => _api.renameTag(p.key, to, dryRun: false));
      return;
    }
    final op = await previewAndApply(
      context,
      applyLabel: 'Rename',
      request: (dryRun) => _api.renameTag(p.key, to, dryRun: dryRun),
    );
    if (op != null) await _load();
  }

  Future<void> _run(Future<Object?> Function() action) async {
    try {
      await action();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
    await _load();
  }

  void _actions(Person p) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: PersonAvatar(name: p.name, contactId: p.contact?.id, avatarHash: p.contact?.avatarHash),
              title: Text(p.name),
              subtitle: Text('${p.count} photo(s)'),
            ),
            const Divider(height: 1),
            if (p.count > 0)
              ListTile(
                leading: const Icon(Icons.photo_library_outlined),
                title: const Text('See photos'),
                onTap: () {
                  Navigator.pop(sheet);
                  context.push(searchLink(QuickKind.person, p.name));
                },
              ),
            if (p.renamed)
              ListTile(
                leading: const Icon(Icons.drive_file_rename_outline),
                title: Text('Rename to "${p.contact!.name}"'),
                subtitle: const Text('Writes the new name into the photos (preview first, can be undone)'),
                onTap: () {
                  Navigator.pop(sheet);
                  _rename(p, p.contact!.name);
                },
              ),
            ListTile(
              leading: const Icon(Icons.contacts_outlined),
              title: Text(p.contact == null ? 'Link to a Google contact' : 'Link to another contact'),
              onTap: () {
                Navigator.pop(sheet);
                _link(p);
              },
            ),
            if (p.contact != null || p.contactMissing)
              ListTile(
                leading: const Icon(Icons.link_off),
                title: const Text('Unlink contact'),
                subtitle: const Text('Keeps the name in the photos'),
                onTap: () {
                  Navigator.pop(sheet);
                  _run(() => _api.linkPerson(p.key, null));
                },
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final people = _people;
    final muted = Theme.of(context).colorScheme.outline;
    final renamed = people?.where((p) => p.renamed).length ?? 0;
    return Scaffold(
      appBar: AppBar(
        title: const Text('People'),
        actions: [IconButton(tooltip: 'Add person', icon: const Icon(Icons.person_add_alt), onPressed: _addPerson)],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: [
            ListTile(
              leading: _syncing
                  ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.sync),
              title: const Text('Sync Google contacts'),
              subtitle: Text(
                _lastSync == null
                    ? 'Reads the contacts on this phone. People with the same name are linked automatically.'
                    : 'Last sync ${DateFormat.yMMMd().add_Hm().format(_lastSync!)} · ${_contacts.length} contacts',
              ),
              onTap: _syncing ? null : _sync,
            ),
            if (renamed > 0)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Text(
                  '$renamed contact(s) changed their name in Google. Tap them to rename them in the photos.',
                  style: TextStyle(color: Theme.of(context).colorScheme.tertiary),
                ),
              ),
            const Divider(),
            if (_error != null) Padding(padding: const EdgeInsets.all(16), child: Text(_error!)),
            if (people == null && _error == null) const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())),
            if (people != null && people.isEmpty)
              Padding(
                padding: const EdgeInsets.all(32),
                child: Text('No people yet.', textAlign: TextAlign.center, style: TextStyle(color: muted)),
              ),
            for (final p in people ?? <Person>[])
              ListTile(
                leading: PersonAvatar(name: p.name, contactId: p.contact?.id, avatarHash: p.contact?.avatarHash),
                title: Text(p.name),
                subtitle: Text(
                  [
                    '${p.count} photo(s)',
                    if (p.renamed) 'Google: ${p.contact!.name}',
                    if (p.contact != null && !p.renamed) 'Google contact',
                    if (p.contactMissing) 'Contact removed',
                  ].join(' · '),
                  style: TextStyle(color: p.renamed || p.contactMissing ? Theme.of(context).colorScheme.tertiary : muted),
                ),
                trailing: p.renamed ? const Icon(Icons.info_outline) : null,
                onTap: () => _actions(p),
              ),
          ],
        ),
      ),
    );
  }
}

class _ContactChooser extends StatefulWidget {
  const _ContactChooser({required this.contacts});
  final List<PhoneContact> contacts;

  @override
  State<_ContactChooser> createState() => _ContactChooserState();
}

class _ContactChooserState extends State<_ContactChooser> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final q = foldAccents(_query.trim());
    final list = widget.contacts.where((c) => q.isEmpty || foldAccents(c.name).contains(q)).toList();
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.7,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: TextField(
                autofocus: true,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search contacts'),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            Expanded(
              child: list.isEmpty
                  ? const Center(child: Text('No contacts. Sync them first.'))
                  : ListView.builder(
                      itemCount: list.length,
                      itemBuilder: (_, i) => ListTile(
                        leading: PersonAvatar(name: list[i].name, contactId: list[i].id, avatarHash: list[i].avatarHash),
                        title: Text(list[i].name),
                        onTap: () => Navigator.pop(context, list[i]),
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
