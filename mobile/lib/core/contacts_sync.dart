import 'dart:convert';

import 'package:flutter_contacts/flutter_contacts.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api_client.dart';

/// Sends the phone's contacts (synced with Google on Android) to the server,
/// so people can be linked to them. Only names and ids are sent; photos only
/// for contacts linked to a person.
class ContactsSync {
  static const _lastSyncKey = 'contactsSyncedAt';
  static const _avatarPrintsKey = 'contactAvatarPrints';
  static const staleAfter = Duration(hours: 12);

  static Future<bool> hasPermission() => FlutterContacts.permissions.has(PermissionType.read);

  static Future<bool> requestPermission() async {
    final status = await FlutterContacts.permissions.request(PermissionType.read);
    return status == PermissionStatus.granted || status == PermissionStatus.limited;
  }

  static Future<DateTime?> lastSync() async {
    final ms = (await SharedPreferences.getInstance()).getInt(_lastSyncKey);
    return ms == null ? null : DateTime.fromMillisecondsSinceEpoch(ms);
  }

  /// Syncs when permission was already granted and the last sync is old.
  /// Never asks for permission. Errors are ignored (it runs in the background).
  static Future<void> syncIfStale(ApiClient api) async {
    try {
      final last = await lastSync();
      if (last != null && DateTime.now().difference(last) < staleAfter) return;
      if (!await hasPermission()) return;
      await run(api);
    } catch (_) {
      // Next time.
    }
  }

  /// Full sync. Returns how many contacts were sent and people auto-linked by name.
  static Future<({int contacts, int linked})> run(ApiClient api) async {
    final all = await FlutterContacts.getAll(properties: {ContactProperty.identifiers});
    final list = <({String id, String name})>[];
    for (final c in all) {
      final name = c.displayName?.trim() ?? '';
      final id = contactKey(c);
      if (name.isEmpty || id == null) continue;
      list.add((id: id, name: name));
    }
    final result = await api.syncContacts(list);
    await _uploadAvatars(api);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_lastSyncKey, DateTime.now().millisecondsSinceEpoch);
    return result;
  }

  /// Android lookup keys survive Google syncs and contact merges; plain ids may not.
  static String? contactKey(Contact c) => c.android?.identifiers?.lookupKey ?? c.id;

  /// Uploads the photo of each linked contact when it changed since last time.
  static Future<void> _uploadAvatars(ApiClient api) async {
    final prefs = await SharedPreferences.getInstance();
    final prints = Map<String, dynamic>.from(jsonDecode(prefs.getString(_avatarPrintsKey) ?? '{}') as Map);
    for (final lc in (await api.people()).map((p) => p.contact).nonNulls) {
      final bytes = await _thumbnail(lc.id);
      if (bytes == null || bytes.length < 4 || bytes[0] != 0xff || bytes[1] != 0xd8) continue;
      final print = fingerprint(bytes);
      if (lc.avatarHash != null && prints[lc.id] == print) continue;
      try {
        await api.uploadAvatar(lc.id, base64Encode(bytes));
        prints[lc.id] = print;
      } catch (_) {
        // Skip this one.
      }
    }
    await prefs.setString(_avatarPrintsKey, jsonEncode(prints));
  }

  /// Ids are lookup keys when the phone provides them, plain contact ids otherwise.
  static Future<List<int>?> _thumbnail(String id) async {
    for (final lookup in [true, false]) {
      try {
        final c = await FlutterContacts.get(id, properties: {ContactProperty.photoThumbnail}, androidLookup: lookup);
        if (c != null) return c.photo?.thumbnail;
      } catch (_) {
        // Try the other kind of id.
      }
    }
    return null;
  }

  /// FNV-1a over the bytes: enough to notice a changed photo.
  static String fingerprint(List<int> bytes) {
    var h = 0x811c9dc5;
    for (final b in bytes) {
      h = ((h ^ b) * 0x01000193) & 0xffffffff;
    }
    return '${bytes.length}-${h.toRadixString(16)}';
  }
}
