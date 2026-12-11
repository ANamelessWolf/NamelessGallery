import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'server_url.dart';

/// One address of the gallery server, e.g. the local network or Tailscale.
typedef ServerAddress = ({String name, String url});

/// Server addresses and device token, kept in encrypted storage.
///
/// The addresses are ways to reach the same server, so they share one token.
class Session extends ChangeNotifier {
  Session({FlutterSecureStorage? storage}) : _storage = storage ?? const FlutterSecureStorage();

  static const _serverKey = 'server';
  static const _serversKey = 'servers';
  static const _tokenKey = 'token';

  final FlutterSecureStorage _storage;
  String? _server;
  String? _token;
  List<ServerAddress> _servers = const [];

  /// The address in use.
  String? get server => _server;

  /// Every saved address, the one in use included.
  List<ServerAddress> get servers => List.unmodifiable(_servers);
  ServerAddress? get current => _servers.where((s) => s.url == _server).firstOrNull;
  String? get token => _token;
  bool get isPaired => _server != null && _token != null;

  Map<String, String> get authHeaders => _token == null ? const {} : {'Authorization': 'Bearer $_token'};

  /// Absolute URL for a server-relative path from the API (e.g. thumbnails).
  String resolve(String path) => path.startsWith('http') ? path : '$_server$path';

  Future<void> load() async {
    _server = await _storage.read(key: _serverKey);
    _token = await _storage.read(key: _tokenKey);
    _servers = _decode(await _storage.read(key: _serversKey));
    // Paired before the app kept a list: the address in use is its first entry.
    _servers = _withServer(_server);
    notifyListeners();
  }

  /// Pairs: [server] is added to the list if needed and becomes the one in use.
  Future<void> save(String server, String token) async {
    await _storage.write(key: _tokenKey, value: token);
    _token = token;
    await _storeServers(_withServer(server));
    await use(server);
  }

  /// Switches to one of the saved addresses.
  Future<void> use(String url) async {
    await _storage.write(key: _serverKey, value: url);
    _server = url;
    notifyListeners();
  }

  /// Adds an address, or replaces the one at [replacing]. Editing the address
  /// in use keeps it in use.
  Future<void> putServer(ServerAddress address, {String? replacing}) async {
    final i = _servers.indexWhere((s) => s.url == replacing);
    await _storeServers(i < 0 ? [..._servers, address] : ([..._servers]..[i] = address));
    if (replacing != null && replacing == _server) {
      await use(address.url);
    } else {
      notifyListeners();
    }
  }

  /// Removes a saved address. The one in use stays.
  Future<void> removeServer(String url) async {
    if (url == _server) return;
    await _storeServers(_servers.where((s) => s.url != url).toList());
    notifyListeners();
  }

  /// Unpairs. The addresses are kept for pairing again.
  Future<void> clear() async {
    await _storage.delete(key: _tokenKey);
    _token = null;
    notifyListeners();
  }

  List<ServerAddress> _withServer(String? url) =>
      url == null || _servers.any((s) => s.url == url) ? _servers : [..._servers, (name: serverNameFor(url), url: url)];

  Future<void> _storeServers(List<ServerAddress> servers) async {
    await _storage.write(
      key: _serversKey,
      value: jsonEncode([
        for (final s in servers) {'name': s.name, 'url': s.url},
      ]),
    );
    _servers = servers;
  }

  static List<ServerAddress> _decode(String? json) {
    if (json == null) return const [];
    try {
      return [
        for (final e in jsonDecode(json) as List<dynamic>)
          if (e case {'name': final String name, 'url': final String url}) (name: name, url: url),
      ];
    } catch (_) {
      return const [];
    }
  }
}
