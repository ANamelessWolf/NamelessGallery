import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Server address and device token, kept in encrypted storage.
class Session extends ChangeNotifier {
  Session({FlutterSecureStorage? storage}) : _storage = storage ?? const FlutterSecureStorage();

  static const _serverKey = 'server';
  static const _tokenKey = 'token';

  final FlutterSecureStorage _storage;
  String? _server;
  String? _token;

  String? get server => _server;
  String? get token => _token;
  bool get isPaired => _server != null && _token != null;

  Map<String, String> get authHeaders => _token == null ? const {} : {'Authorization': 'Bearer $_token'};

  /// Absolute URL for a server-relative path from the API (e.g. thumbnails).
  String resolve(String path) => path.startsWith('http') ? path : '$_server$path';

  Future<void> load() async {
    _server = await _storage.read(key: _serverKey);
    _token = await _storage.read(key: _tokenKey);
    notifyListeners();
  }

  Future<void> save(String server, String token) async {
    await _storage.write(key: _serverKey, value: server);
    await _storage.write(key: _tokenKey, value: token);
    _server = server;
    _token = token;
    notifyListeners();
  }

  Future<void> clear() async {
    await _storage.delete(key: _tokenKey);
    _token = null;
    notifyListeners();
  }
}
