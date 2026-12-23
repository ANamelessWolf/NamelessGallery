import 'package:intl/intl.dart';

import 'models.dart';

enum AlbumSort {
  updated('Updated'),
  name('Name'),
  size('Most files');

  const AlbumSort(this.label);
  final String label;
}

/// Filters albums by name or place (any case) and orders them.
List<CategorySummary> arrangeAlbums(List<CategorySummary> list, String filter, AlbumSort sort) {
  final q = filter.trim().toLowerCase();
  final shown = q.isEmpty
      ? [...list]
      : list.where((c) => c.name.toLowerCase().contains(q) || c.places.any((p) => p.toLowerCase().contains(q))).toList();
  switch (sort) {
    case AlbumSort.name:
      shown.sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    case AlbumSort.size:
      shown.sort((a, b) => b.count.compareTo(a.count));
    case AlbumSort.updated:
      final never = DateTime.fromMillisecondsSinceEpoch(0);
      shown.sort((a, b) => (b.latestAt ?? never).compareTo(a.latestAt ?? never));
  }
  return shown;
}

/// A date range in short form, as album cards show it: "5 Oct 2026",
/// "12 – 28 Oct 2026", "Aug – Oct 2026" or "Dec 2024 – Mar 2025". Days in UTC,
/// like the web app.
String formatDateRange(DateTime? from, DateTime? to) {
  if (from == null && to == null) return '';
  final start = (from ?? to!).toUtc();
  final end = (to ?? from!).toUtc();
  final day = DateFormat('d MMM y');
  final month = DateFormat('MMM');
  final monthYear = DateFormat('MMM y');
  final sameYear = start.year == end.year;
  final sameMonth = sameYear && start.month == end.month;
  if (sameMonth && start.day == end.day) return day.format(end);
  if (sameMonth) return '${start.day} – ${day.format(end)}';
  if (sameYear) return '${month.format(start)} – ${monthYear.format(end)}';
  return '${monthYear.format(start)} – ${monthYear.format(end)}';
}
