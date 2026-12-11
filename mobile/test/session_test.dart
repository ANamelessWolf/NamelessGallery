import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/api_client.dart';
import 'package:nameless_gallery/core/server_url.dart';
import 'package:nameless_gallery/core/session.dart';
import 'package:nameless_gallery/widgets/server_picker.dart';
import 'package:provider/provider.dart';

const lan = 'http://192.168.1.10:3080';
const tail = 'http://100.101.1.2:3080';

/// Answers the address check without a network.
class FakeApi extends ApiClient {
  FakeApi(super.session, this.failure);
  ApiException? failure;

  @override
  Future<String> verify(String server, String token) async => failure == null ? 'Phone' : throw failure!;
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({'server': lan, 'token': 't'}));

  test('names addresses by their network', () {
    expect(serverNameFor(lan), 'Local network');
    expect(serverNameFor(tail), 'Tailscale');
    expect(serverNameFor('http://pc.tail1234.ts.net:3080'), 'Tailscale');
    expect(serverNameFor('https://example.com'), 'example.com');
  });

  test('an earlier pairing becomes the first address', () async {
    final s = Session();
    await s.load();
    expect(s.servers, [(name: 'Local network', url: lan)]);
    expect(s.isPaired, isTrue);
  });

  test('addresses share the token and survive a restart and unpairing', () async {
    final s = Session();
    await s.load();
    await s.putServer((name: 'Tailscale', url: tail));
    expect(s.server, lan);
    await s.use(tail);
    expect(s.resolve('/x'), '$tail/x');

    final again = Session();
    await again.load();
    expect(again.server, tail);
    expect(again.token, 't');
    expect(again.servers.map((a) => a.url), [lan, tail]);

    await again.clear();
    expect(again.isPaired, isFalse);
    expect(again.servers, hasLength(2));
  });

  test('editing the address in use keeps it in use; it cannot be removed', () async {
    final s = Session();
    await s.load();
    await s.putServer((name: 'Home', url: 'http://192.168.1.20:3080'), replacing: lan);
    expect(s.server, 'http://192.168.1.20:3080');
    expect(s.current!.name, 'Home');
    await s.removeServer(s.server!);
    expect(s.servers, hasLength(1));
  });

  group('picker', () {
    Future<(Session, FakeApi)> open(WidgetTester tester, ApiException? failure) async {
      final session = Session();
      await session.load();
      final api = FakeApi(session, failure);
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider.value(value: session),
            Provider<ApiClient>.value(value: api),
          ],
          child: const MaterialApp(home: Scaffold(body: ServerTile())),
        ),
      );
      await tester.tap(find.text('Server'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add address'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).first, '100.101.1.2:3080');
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      expect(session.server, lan);
      await tester.tap(find.text('Tailscale'));
      await tester.pumpAndSettle();
      return (session, api);
    }

    testWidgets('adds an address and switches to it', (tester) async {
      final (session, api) = await open(tester, null);
      expect(session.server, tail);
      expect(api.visibilityVersion.value, 1);
      expect(find.text('Add address'), findsNothing);
    });

    testWidgets('an unreachable address is only used on request', (tester) async {
      final (session, _) = await open(tester, ApiException('Cannot reach the server'));
      expect(session.server, lan);
      await tester.tap(find.text('Use anyway'));
      await tester.pumpAndSettle();
      expect(session.server, tail);
    });

    testWidgets('an address that rejects the token is not used', (tester) async {
      final (session, _) = await open(tester, ApiException('Not valid', statusCode: 401));
      expect(session.server, lan);
      expect(session.isPaired, isTrue);
      expect(find.text('Use anyway'), findsNothing);
    });
  });
}
