import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/models.dart';
import 'package:nameless_gallery/core/server_url.dart';
import 'package:nameless_gallery/screens/map_screen.dart';
import 'package:nameless_gallery/widgets/media_grid.dart';

void main() {
  group('server url', () {
    test('accepts LAN and Tailscale over http', () {
      expect(normalizeServerUrl('192.168.1.10:3000'), 'http://192.168.1.10:3000');
      expect(normalizeServerUrl('http://10.0.0.5:3000/'), 'http://10.0.0.5:3000');
      expect(normalizeServerUrl('http://100.101.1.2:3000'), 'http://100.101.1.2:3000');
      expect(normalizeServerUrl('http://pc.tail1234.ts.net:3000'), 'http://pc.tail1234.ts.net:3000');
      expect(normalizeServerUrl('http://gallery.local'), 'http://gallery.local');
    });

    test('requires https for public hosts', () {
      expect(() => normalizeServerUrl('http://example.com'), throwsA(isA<ServerUrlException>()));
      expect(() => normalizeServerUrl('http://8.8.8.8:3000'), throwsA(isA<ServerUrlException>()));
      expect(() => normalizeServerUrl('http://172.32.0.1'), throwsA(isA<ServerUrlException>()));
      expect(normalizeServerUrl('https://example.com'), 'https://example.com');
    });

    test('parses the pairing QR payload', () {
      final data = parsePairingUri('namelessgallery://pair?server=http%3A%2F%2F192.168.1.5%3A3000&token=abc');
      expect(data.server, 'http://192.168.1.5:3000');
      expect(data.token, 'abc');
      expect(() => parsePairingUri('https://evil.example/pair?token=x'), throwsA(isA<ServerUrlException>()));
    });
  });

  group('filters', () {
    test('omit empty values', () {
      expect(const MediaFilters().toQuery(), isEmpty);
      expect(
        MediaFilters(category: 'Viajes', tags: const ['a', 'b'], from: DateTime(2025, 1, 2), favorite: true).toQuery(),
        {'category': 'Viajes', 'tags': 'a,b', 'from': '2025-01-02', 'favorite': 'true'},
      );
    });

    test('any tag', () {
      expect(const MediaFilters(tags: ['a', 'b'], anyTag: true).toQuery(), {'tags': 'a,b', 'tagMatch': 'any'});
      expect(const MediaFilters(tags: ['a'], anyTag: true).toQuery(), {'tags': 'a'});
    });

    test('untagged', () {
      const f = MediaFilters(category: 'Cosplay', untagged: true);
      expect(f.toQuery(), {'category': 'Cosplay', 'untagged': 'true'});
      expect(const MediaFilters(untagged: true).isEmpty, isFalse);
    });

    test('duplicates', () {
      expect(const MediaFilters(sub: 'Ranma', duplicates: true).toQuery(), {
        'sub': 'Ranma',
        'duplicates': 'true',
        'withOriginals': 'true',
      });
      expect(const MediaFilters(duplicates: true).isEmpty, isFalse);
    });

    test('similar', () {
      expect(const MediaFilters(sub: 'Ranma', similar: true).toQuery(), {
        'sub': 'Ranma',
        'similar': 'true',
        'withOriginals': 'true',
      });
      expect(const MediaFilters(similar: true).isEmpty, isFalse);
      expect(const MediaFilters(similar: true).copyWith(q: 'a').similar, isTrue);
    });

    test('unknown', () {
      expect(const MediaFilters(sub: 'Ranma', unknown: true).toQuery(), {'sub': 'Ranma', 'unknown': 'true'});
      expect(const MediaFilters(unknown: true).isEmpty, isFalse);
    });
  });

  test('media offset time', () {
    final m = MediaItem.fromJson({
      'id': '1',
      'type': 'image',
      'root': 'Main',
      'path': 'a.jpg',
      'name': 'a.jpg',
      'tags': [],
      'people': [],
      'takenAt': '2025-11-02T20:15:01.000Z',
      'takenAtOffset': '-06:00',
      'sizeBytes': 1,
      'thumbs': {'small': 's', 'medium': 'm', 'large': 'l'},
      'fileUrl': 'f',
    });
    expect(m.localTakenAt!.hour, 14);
    expect(m.duplicate, isFalse);
    expect(m.similar, isFalse);
  });

  test('privacy settings default to hidden', () {
    final p = PrivacySettings.fromJson({'feedMode': 'mixed'});
    expect(p.showNsfw, isFalse);
    expect(p.showPrivate, isFalse);
    expect(PrivacySettings.fromJson({'showNsfw': true, 'showPrivate': false}).showNsfw, isTrue);
  });

  test('grid columns per width', () {
    expect(gridColumns(390), 3);
    expect(gridColumns(700), 4);
    expect(gridColumns(1000), 5);
    expect(gridColumns(1280), 6);
  });

  test('map bounds normalization', () {
    expect(normalizeBounds(170, -95, 200, 95), [170, -90, -160, 90]);
    expect(normalizeBounds(-400, -10, 400, 10), [-180, -10, 180, 10]);
  });
}
