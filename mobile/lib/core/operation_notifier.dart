import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'organize.dart';

/// Keeps the app alive while an operation runs and tells the user when it ends.
///
/// While waiting, an Android foreground service shows "Applying changes" with
/// the progress, so the person can switch apps. When the operation ends with
/// the app in the background, a notification says how it went; tapping it
/// opens the app. Notifications are a nicety: every call ignores failures
/// (no permission, tests without the plugin).
class OperationNotifier {
  OperationNotifier._();

  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;
  static const _serviceId = 4100;
  static const _doneId = 4101;

  static const _running = AndroidNotificationDetails(
    'operations_running',
    'Changes in progress',
    channelDescription: 'Shown while edits of several files are applied',
    importance: Importance.low,
    priority: Priority.low,
    ongoing: true,
    onlyAlertOnce: true,
    showWhen: false,
  );

  static const _finished = AndroidNotificationDetails(
    'operations_done',
    'Changes finished',
    channelDescription: 'When edits of several files end while the app is in the background',
    importance: Importance.high,
    priority: Priority.high,
  );

  static AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  static Future<void> _init() async {
    if (_ready) return;
    await _plugin.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('ic_stat_gallery')),
    );
    _ready = true;
  }

  /// Starts the foreground service. Asks for the notification permission
  /// the first time (Android 13+); the work goes on without it.
  static Future<void> begin(int files) async {
    try {
      await _init();
      await _android?.requestNotificationsPermission();
      await _android?.cancel(id: _doneId);
      await _android?.startForegroundService(
        id: _serviceId,
        title: 'Applying changes',
        body: _filesText(files),
        notificationDetails: _running,
        startType: AndroidServiceStartType.startNotSticky,
        foregroundServiceTypes: {AndroidServiceForegroundType.foregroundServiceTypeDataSync},
      );
    } catch (_) {}
  }

  /// Updates the progress in the ongoing notification.
  static Future<void> progress(OperationState op) async {
    if (!_ready || op.steps == 0) return;
    try {
      await _android?.show(
        id: _serviceId,
        title: 'Applying changes',
        body: '${op.done} of ${_filesText(op.steps)}',
        notificationDetails: AndroidNotificationDetails(
          _running.channelId,
          _running.channelName,
          channelDescription: _running.channelDescription,
          importance: Importance.low,
          priority: Priority.low,
          ongoing: true,
          onlyAlertOnce: true,
          showWhen: false,
          showProgress: true,
          maxProgress: op.steps,
          progress: op.done,
        ),
      );
    } catch (_) {}
  }

  /// Stops the service; with the app in the background, posts how it went.
  /// [error] is set when waiting failed (the server may still finish).
  static Future<void> end({OperationState? op, String? error}) async {
    if (!_ready) return;
    try {
      await _android?.stopForegroundService();
      final state = WidgetsBinding.instance.lifecycleState;
      if (state == AppLifecycleState.resumed) return;
      final (title, body) = finishedText(op: op, error: error);
      await _android?.show(id: _doneId, title: title, body: body, notificationDetails: _finished);
    } catch (_) {}
  }

  static String _filesText(int n) => '$n file${n == 1 ? '' : 's'}';

  /// Title and text of the "finished" notification.
  static (String, String) finishedText({OperationState? op, String? error}) {
    if (op == null) return ('Could not follow the changes', '${error ?? 'Unknown error'}. Open the app to check them.');
    if (op.ok) return ('Changes applied', 'Done: ${_filesText(op.steps)} changed.');
    if (op.failures.isNotEmpty) {
      final failed = op.failures.length;
      return (
        failed == op.steps ? 'No file could be changed' : '$failed of ${_filesText(op.steps)} could not be changed',
        'Open the app to see why.',
      );
    }
    return ('Changes finished: ${op.status}', op.error ?? 'Open the app to check them.');
  }
}
