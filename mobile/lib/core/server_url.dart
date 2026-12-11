/// Rules for the server address.
///
/// HTTPS is always accepted. Plain HTTP is only accepted for hosts on the
/// local network (private IPv4 ranges, localhost, `.local` names) or inside
/// Tailscale (100.64.0.0/10 and `*.ts.net`), whose traffic is already
/// encrypted by WireGuard.
library;

class ServerUrlException implements Exception {
  ServerUrlException(this.message);
  final String message;
  @override
  String toString() => message;
}

bool _inRange(List<int> ip, List<int> net, int prefix) {
  final a = (ip[0] << 24) | (ip[1] << 16) | (ip[2] << 8) | ip[3];
  final b = (net[0] << 24) | (net[1] << 16) | (net[2] << 8) | net[3];
  final mask = prefix == 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) & 0xFFFFFFFF;
  return (a & mask) == (b & mask);
}

List<int>? _parseIpv4(String host) {
  final parts = host.split('.');
  if (parts.length != 4) return null;
  final nums = parts.map(int.tryParse).toList();
  if (nums.any((n) => n == null || n < 0 || n > 255)) return null;
  return nums.cast<int>();
}

/// True when plain HTTP is acceptable for [host].
bool isLocalHost(String host) {
  final h = host.toLowerCase();
  if (h == 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.ts.net')) return true;
  final ip = _parseIpv4(h);
  if (ip == null) return false;
  return _inRange(ip, [10, 0, 0, 0], 8) ||
      _inRange(ip, [172, 16, 0, 0], 12) ||
      _inRange(ip, [192, 168, 0, 0], 16) ||
      _inRange(ip, [127, 0, 0, 0], 8) ||
      _inRange(ip, [169, 254, 0, 0], 16) ||
      _inRange(ip, [100, 64, 0, 0], 10);
}

/// Default name of an address: the network it goes through, or its host.
String serverNameFor(String url) {
  final host = Uri.parse(url).host.toLowerCase();
  final ip = _parseIpv4(host);
  if (host.endsWith('.ts.net') || (ip != null && _inRange(ip, [100, 64, 0, 0], 10))) return 'Tailscale';
  return isLocalHost(host) ? 'Local network' : host;
}

/// Normalizes user input ("192.168.1.5:3000" → "http://192.168.1.5:3000")
/// and enforces the HTTP rule. Throws [ServerUrlException].
String normalizeServerUrl(String input) {
  var text = input.trim();
  if (text.isEmpty) throw ServerUrlException('Enter the server address');
  if (!text.contains('://')) text = 'http://$text';
  final uri = Uri.tryParse(text);
  if (uri == null || uri.host.isEmpty || !(uri.scheme == 'http' || uri.scheme == 'https')) {
    throw ServerUrlException('Invalid server address');
  }
  if (uri.scheme == 'http' && !isLocalHost(uri.host)) {
    throw ServerUrlException('Plain HTTP is only allowed on the local network or Tailscale. Use HTTPS.');
  }
  final port = uri.hasPort ? ':${uri.port}' : '';
  final path = uri.path.replaceAll(RegExp(r'/+$'), '');
  return '${uri.scheme}://${uri.host}$port$path';
}

class PairingData {
  PairingData(this.server, this.token);
  final String server;
  final String token;
}

/// Parses the QR payload shown by the web app:
/// `namelessgallery://pair?server=<url>&token=<token>`.
PairingData parsePairingUri(String raw) {
  final uri = Uri.tryParse(raw.trim());
  if (uri == null || uri.scheme != 'namelessgallery' || uri.host != 'pair') {
    throw ServerUrlException('This QR code is not a NamelessGallery pairing code');
  }
  final server = uri.queryParameters['server'];
  final token = uri.queryParameters['token'];
  if (server == null || token == null || token.isEmpty) {
    throw ServerUrlException('Incomplete pairing code');
  }
  return PairingData(normalizeServerUrl(server), token);
}
