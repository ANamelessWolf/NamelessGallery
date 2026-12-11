import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/server_url.dart';
import '../core/session.dart';

/// Settings entry: the address in use; tapping it opens the list to choose from.
class ServerTile extends StatelessWidget {
  const ServerTile({super.key});

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    return ListTile(
      leading: const Icon(Icons.dns_outlined),
      title: const Text('Server'),
      subtitle: Text(
        session.current == null ? session.server ?? '—' : '${session.current!.name}\n${session.current!.url}',
      ),
      trailing: const Icon(Icons.arrow_drop_down),
      onTap: () => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        showDragHandle: true,
        useSafeArea: true,
        builder: (_) => const _ServerSheet(),
      ),
    );
  }
}

enum _Action { edit, remove }

class _ServerSheet extends StatefulWidget {
  const _ServerSheet();

  @override
  State<_ServerSheet> createState() => _ServerSheetState();
}

class _ServerSheetState extends State<_ServerSheet> {
  /// Address being checked.
  String? _checking;

  /// Address whose check failed, and why.
  ({ServerAddress address, String message, bool unreachable})? _failed;

  /// Checks the address with this device's token before switching to it.
  Future<void> _select(ServerAddress address) async {
    final session = context.read<Session>();
    if (address.url == session.server) return Navigator.of(context).pop();
    setState(() {
      _checking = address.url;
      _failed = null;
    });
    try {
      await context.read<ApiClient>().verify(address.url, session.token ?? '');
      if (mounted) await _use(address);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _failed = (address: address, message: e.message, unreachable: e.statusCode == null));
      }
    } finally {
      if (mounted) setState(() => _checking = null);
    }
  }

  Future<void> _use(ServerAddress address) async {
    final api = context.read<ApiClient>();
    final messenger = ScaffoldMessenger.of(context);
    Navigator.of(context).pop();
    await api.useServer(address.url);
    messenger.showSnackBar(SnackBar(content: Text('Connected through ${address.name}')));
  }

  Future<void> _edit([ServerAddress? address]) async {
    final session = context.read<Session>();
    final api = context.read<ApiClient>();
    final result = await showDialog<ServerAddress>(
      context: context,
      builder: (_) => _ServerDialog(address: address, others: session.servers.where((s) => s != address).toList()),
    );
    if (result == null) return;
    final active = address != null && address.url == session.server;
    await session.putServer(result, replacing: address?.url);
    if (active && result.url != address.url) api.reloadScreens();
    if (mounted) setState(() => _failed = null);
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final scheme = Theme.of(context).colorScheme;
    final failed = _failed;
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.only(bottom: 16),
      children: [
        for (final s in session.servers)
          ListTile(
            enabled: _checking == null,
            selected: s.url == session.server,
            leading: _checking == s.url
                ? const SizedBox.square(dimension: 24, child: CircularProgressIndicator(strokeWidth: 2.5))
                : Icon(s.url == session.server ? Icons.radio_button_checked : Icons.radio_button_off),
            title: Text(s.name),
            subtitle: Text(s.url),
            onTap: () => _select(s),
            trailing: PopupMenuButton<_Action>(
              enabled: _checking == null,
              onSelected: (action) => switch (action) {
                _Action.edit => _edit(s),
                _Action.remove => session.removeServer(s.url),
              },
              itemBuilder: (_) => [
                const PopupMenuItem(value: _Action.edit, child: Text('Edit')),
                PopupMenuItem(
                  value: _Action.remove,
                  enabled: s.url != session.server,
                  child: Text(s.url == session.server ? 'Remove (in use)' : 'Remove'),
                ),
              ],
            ),
          ),
        if (failed != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: Text('${failed.address.name}: ${failed.message}', style: TextStyle(color: scheme.error)),
                ),
                if (failed.unreachable)
                  TextButton(onPressed: () => _use(failed.address), child: const Text('Use anyway')),
              ],
            ),
          ),
        ListTile(
          enabled: _checking == null,
          leading: const Icon(Icons.add),
          title: const Text('Add address'),
          subtitle: const Text('Another way to reach the same server, e.g. Tailscale'),
          onTap: _edit,
        ),
      ],
    );
  }
}

/// Name and address of one entry. Pops the normalized address, or null.
class _ServerDialog extends StatefulWidget {
  const _ServerDialog({this.address, required this.others});
  final ServerAddress? address;
  final List<ServerAddress> others;

  @override
  State<_ServerDialog> createState() => _ServerDialogState();
}

class _ServerDialogState extends State<_ServerDialog> {
  late final _name = TextEditingController(text: widget.address?.name);
  late final _url = TextEditingController(text: widget.address?.url);
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _url.dispose();
    super.dispose();
  }

  void _save() {
    try {
      final url = normalizeServerUrl(_url.text);
      if (widget.others.any((s) => s.url == url)) throw ServerUrlException('This address is already in the list');
      final name = _name.text.trim();
      Navigator.of(context).pop((name: name.isEmpty ? serverNameFor(url) : name, url: url));
    } on ServerUrlException catch (e) {
      setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.address == null ? 'Add address' : 'Edit address'),
    scrollable: true,
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(
          controller: _url,
          autofocus: true,
          keyboardType: TextInputType.url,
          autocorrect: false,
          decoration: InputDecoration(
            labelText: 'Address',
            hintText: '100.101.102.103:3080',
            errorText: _error,
            errorMaxLines: 3,
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _name,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'Name (optional)', hintText: 'Tailscale'),
          onSubmitted: (_) => _save(),
        ),
      ],
    ),
    actions: [
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
      FilledButton(onPressed: _save, child: const Text('Save')),
    ],
  );
}
