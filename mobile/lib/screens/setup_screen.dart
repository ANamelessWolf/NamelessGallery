import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/server_url.dart';
import '../core/session.dart';

/// First run: scan the QR code shown in the web app (Settings → Devices), or
/// enter the server address and the pairing secret manually.
class SetupScreen extends StatefulWidget {
  const SetupScreen({super.key});

  @override
  State<SetupScreen> createState() => _SetupScreenState();
}

class _SetupScreenState extends State<SetupScreen> {
  final _server = TextEditingController();
  final _secret = TextEditingController();
  final _name = TextEditingController(text: 'Android');
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final previous = context.read<Session>().server;
    if (previous != null) _server.text = previous;
  }

  @override
  void dispose() {
    _server.dispose();
    _secret.dispose();
    _name.dispose();
    super.dispose();
  }

  Future<void> _finish(String server, String token) async {
    final api = context.read<ApiClient>();
    await api.verify(server, token);
    if (!mounted) return;
    await context.read<Session>().save(server, token);
    if (mounted) context.go('/');
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _scan() async {
    final raw = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const _ScannerPage()));
    if (raw == null) return;
    await _run(() async {
      final data = parsePairingUri(raw);
      await _finish(data.server, data.token);
    });
  }

  Future<void> _manual() => _run(() async {
    final server = normalizeServerUrl(_server.text);
    final token = await context.read<ApiClient>().pair(
      server,
      _secret.text,
      _name.text.trim().isEmpty ? 'Android' : _name.text.trim(),
    );
    await _finish(server, token);
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              padding: const EdgeInsets.all(24),
              shrinkWrap: true,
              children: [
                Text('NamelessGallery', style: theme.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                const Text('Connect to the gallery server on your network.'),
                const SizedBox(height: 24),
                FilledButton.icon(
                  onPressed: _busy ? null : _scan,
                  icon: const Icon(Icons.qr_code_scanner),
                  label: const Padding(padding: EdgeInsets.all(12), child: Text('Scan QR code')),
                ),
                const SizedBox(height: 8),
                Text(
                  'In the web app: Settings → Devices → Create device and show QR.',
                  style: theme.textTheme.bodySmall,
                ),
                const Divider(height: 48),
                Text('Manual setup', style: theme.textTheme.titleMedium),
                const SizedBox(height: 12),
                TextField(
                  controller: _server,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(
                    labelText: 'Server',
                    hintText: '192.168.1.10:3000',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _secret,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Pairing secret', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Device name', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 16),
                OutlinedButton(onPressed: _busy ? null : _manual, child: const Text('Connect')),
                if (_busy)
                  const Padding(
                    padding: EdgeInsets.only(top: 16),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                  ),
                const SizedBox(height: 16),
                Text(
                  'Plain HTTP is only allowed for local network and Tailscale addresses.',
                  style: theme.textTheme.bodySmall,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ScannerPage extends StatefulWidget {
  const _ScannerPage();

  @override
  State<_ScannerPage> createState() => _ScannerPageState();
}

class _ScannerPageState extends State<_ScannerPage> {
  bool _done = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan pairing code')),
      body: MobileScanner(
        onDetect: (capture) {
          if (_done) return;
          final value = capture.barcodes.map((b) => b.rawValue).whereType<String>().firstOrNull;
          if (value == null) return;
          _done = true;
          Navigator.of(context).pop(value);
        },
      ),
    );
  }
}
