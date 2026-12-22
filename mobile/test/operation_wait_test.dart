import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nameless_gallery/core/api_client.dart';
import 'package:nameless_gallery/core/operation_notifier.dart';
import 'package:nameless_gallery/core/organize.dart';
import 'package:nameless_gallery/core/session.dart';

/// Answers each request with the next reply; a null reply drops the connection.
class Replies implements HttpClientAdapter {
  Replies(this.replies);
  final List<(int, Object)?> replies;
  int calls = 0;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    final reply = replies[calls++];
    if (reply == null) throw DioException.connectionError(requestOptions: options, reason: 'offline');
    return ResponseBody.fromString(jsonEncode(reply.$2), reply.$1, headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    });
  }

  @override
  void close({bool force = false}) {}
}

Map<String, Object> op(String status, List<String> steps) => {
  'status': status,
  'steps': [for (final s in steps) {'status': s, 'mediaId': 'm', 'name': 'a.jpg'}],
};

void main() {
  late Session session;
  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({'server': 'http://server', 'token': 't'});
    session = Session();
    await session.load();
  });

  ApiClient client(Replies replies) =>
      ApiClient(session, dio: Dio(BaseOptions(baseUrl: 'http://server/api'))..httpClientAdapter = replies);

  test('keeps waiting through dropped connections and reports progress', () async {
    final replies = Replies([
      (200, op('running', ['done', 'pending'])),
      null,
      (503, {'message': 'busy'}),
      (200, op('done', ['done', 'done'])),
    ]);
    final seen = <int>[];
    final result = await client(replies).waitForOperation('x', every: Duration.zero, onUpdate: (o) => seen.add(o.done));
    expect(result.ok, isTrue);
    expect(seen, [1, 2]);
    expect(replies.calls, 4);
  });

  test('gives up on errors that are not about the connection', () async {
    final replies = Replies([(404, {'message': 'Operation not found'})]);
    expect(client(replies).waitForOperation('x', every: Duration.zero), throwsA(isA<ApiException>()));
  });

  test('finished notification text', () {
    final ok = OperationState.fromJson(op('done', ['done', 'done']));
    expect(OperationNotifier.finishedText(op: ok), ('Changes applied', 'Done: 2 files changed.'));
    final partial = OperationState.fromJson({
      'status': 'partial',
      'steps': [
        {'status': 'done'},
        {'status': 'failed', 'error': 'EPERM', 'mediaId': 'm', 'name': 'b.jpg'},
      ],
    });
    expect(OperationNotifier.finishedText(op: partial).$1, '1 of 2 files could not be changed');
    expect(OperationNotifier.finishedText(error: 'Cannot reach the server').$1, 'Could not follow the changes');
  });
}
