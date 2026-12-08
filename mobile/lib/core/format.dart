import 'package:intl/intl.dart';

import 'models.dart';

String formatDuration(double? seconds) {
  if (seconds == null) return '';
  final s = seconds.round();
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  final sec = (s % 60).toString().padLeft(2, '0');
  return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:$sec' : '$m:$sec';
}

String formatBytes(int bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  var value = bytes.toDouble();
  var unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return '${value.toStringAsFixed(unit == 0 ? 0 : 1)} ${units[unit]}';
}

String formatTakenAt(MediaItem m, {bool withTime = true}) {
  final t = m.localTakenAt;
  if (t == null) return '';
  return (withTime ? DateFormat.yMMMd().add_Hm() : DateFormat.yMMMd()).format(t);
}
