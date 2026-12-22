/// Organize and edit: request builders, plan / operation DTOs and crop math
/// (mirrors backend/src/organize and web/src/app/shared/editor.model.ts).
library;

import 'dart:math' as math;

// ─── Metadata edit ─────────────────────────────────────────────────────────

/// "a, b ,c" -> ["a","b","c"]
List<String> splitList(String value) => value.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

/// Builds the `changes` of `PATCH /media/bulk` for one file: tags, people and characters
/// to add and remove (case-insensitive diff), a new category / subcategory and,
/// when [setCollection] is true, the collection (`primaryTag`; null takes the files
/// out of theirs). Returns null when nothing changes.
Map<String, dynamic>? buildChanges({
  required List<String> beforeTags,
  required List<String> afterTags,
  List<String> beforePeople = const [],
  List<String> afterPeople = const [],
  List<String> beforeCharacters = const [],
  List<String> afterCharacters = const [],
  required String? beforeCategory,
  required String? beforeSubcategory,
  required String category,
  required String subcategory,
  bool setCollection = false,
  String? collection,
}) {
  String key(String s) => s.toLowerCase();
  ({List<String> add, List<String> remove}) diff(List<String> before, List<String> after) {
    final beforeKeys = before.map(key).toSet();
    final afterKeys = after.map(key).toSet();
    return (
      add: after.where((t) => !beforeKeys.contains(key(t))).toList(),
      remove: before.where((t) => !afterKeys.contains(key(t))).toList(),
    );
  }

  final (:add, :remove) = diff(beforeTags, afterTags);
  final people = diff(beforePeople, afterPeople);
  final characters = diff(beforeCharacters, afterCharacters);

  final cat = category.trim();
  final sub = cat.isEmpty ? '' : subcategory.trim();
  final moved = cat != (beforeCategory ?? '') || sub != (beforeSubcategory ?? '');

  final changes = <String, dynamic>{
    if (add.isNotEmpty) 'addTags': add,
    if (remove.isNotEmpty) 'removeTags': remove,
    if (people.add.isNotEmpty) 'addPeople': people.add,
    if (people.remove.isNotEmpty) 'removePeople': people.remove,
    if (characters.add.isNotEmpty) 'addCharacters': characters.add,
    if (characters.remove.isNotEmpty) 'removeCharacters': characters.remove,
    if (moved) 'placement': {'category': cat.isEmpty ? null : cat, 'subcategory': sub.isEmpty ? null : sub},
    if (setCollection && sub.isNotEmpty) 'primaryTag': collection,
  };
  return changes.isEmpty ? null : changes;
}

/// Names every list has (case-insensitive), in the first list's order and spelling.
/// Group edits show only these: names some files lack are left as they are.
List<String> commonNames(List<List<String>> lists) {
  if (lists.isEmpty) return [];
  final rest = [for (final l in lists.skip(1)) l.map((v) => v.toLowerCase()).toSet()];
  final seen = <String>{};
  return [
    for (final v in lists.first)
      if (seen.add(v.toLowerCase()) && rest.every((s) => s.contains(v.toLowerCase()))) v,
  ];
}

/// The value all files share, or null when they differ (`mixed`).
({String? value, bool mixed}) commonValue(List<String?> values) {
  if (values.isEmpty) return (value: null, mixed: false);
  final first = values.first;
  final same = values.every((v) => v == first);
  return (value: same ? first : null, mixed: !same);
}

/// Same rules as the server's folder names (validateFolderName in
/// backend/src/common/library-path.ts), for early feedback. Empty is allowed.
String? folderNameProblem(String name) {
  final v = name.trim();
  if (v.isEmpty) return null;
  if (RegExp(r'[\\/:*?"<>|]').hasMatch(v)) return 'Cannot contain \\ / : * ? " < > |';
  if (v == '.' || v == '..') return 'Invalid folder name';
  if (v.endsWith('.')) return 'Cannot end with a dot';
  return null;
}

// ─── Plans and operations ──────────────────────────────────────────────────

class PlanItem {
  PlanItem({required this.name, required this.from, required this.to, required this.skipped, required this.warnings});
  factory PlanItem.fromJson(Map<String, dynamic> j) {
    String? place(dynamic p) => p == null ? null : '${p['root']}/${p['path']}';
    return PlanItem(
      name: j['name'] as String,
      from: place(j['from'])!,
      to: place(j['to']),
      skipped: j['skipped'] as String?,
      warnings: (j['warnings'] as List<dynamic>? ?? const []).cast<String>(),
    );
  }
  final String name;
  final String from;
  final String? to;
  final String? skipped;
  final List<String> warnings;
}

class Plan {
  Plan({
    required this.summary,
    required this.writable,
    required this.items,
    required this.moves,
    required this.metadata,
    required this.skipped,
    required this.warnings,
  });
  factory Plan.fromJson(Map<String, dynamic> j) {
    final counts = j['counts'] as Map<String, dynamic>;
    return Plan(
      summary: j['summary'] as String,
      writable: j['writable'] as bool? ?? false,
      items: (j['items'] as List<dynamic>).map((e) => PlanItem.fromJson(e as Map<String, dynamic>)).toList(),
      moves: (counts['moves'] as num).toInt(),
      metadata: (counts['metadata'] as num).toInt(),
      skipped: (counts['skipped'] as num).toInt(),
      warnings: (j['warnings'] as List<dynamic>? ?? const []).cast<String>(),
    );
  }
  final String summary;

  /// False when the server runs with MEDIA_MODE=ro: the preview works, applying does not.
  final bool writable;
  final List<PlanItem> items;
  final int moves;
  final int metadata;
  final int skipped;
  final List<String> warnings;

  List<String> get allWarnings => [...warnings, for (final i in items) ...i.warnings];
  bool get hasWork => items.any((i) => i.skipped == null);
}

class PlanResult {
  PlanResult(this.operationId, this.plan);
  factory PlanResult.fromJson(Map<String, dynamic> j) =>
      PlanResult(j['operationId'] as String?, Plan.fromJson(j['plan'] as Map<String, dynamic>));
  final String? operationId;
  final Plan plan;
}

/// A file of an operation that could not be changed, and why.
typedef StepFailure = ({String mediaId, String name, String error});

class OperationState {
  OperationState({
    required this.status,
    required this.error,
    required this.created,
    this.failures = const [],
    this.steps = 0,
    this.done = 0,
  });
  factory OperationState.fromJson(Map<String, dynamic> j) {
    final steps = (j['steps'] as List<dynamic>? ?? const []).cast<Map<String, dynamic>>();
    final errors = steps.map((s) => s['error']).whereType<String>();
    final created = steps.map((s) => s['created']).whereType<Map<String, dynamic>>();
    return OperationState(
      status: j['status'] as String,
      error: (j['error'] as String?) ?? (errors.isEmpty ? null : errors.first),
      created: created.isEmpty ? null : created.first['path'] as String?,
      steps: steps.length,
      done: steps.where((s) => s['status'] == 'done').length,
      failures: [
        for (final s in steps)
          if (s['status'] == 'failed')
            (
              mediaId: s['mediaId'] as String? ?? '',
              name: s['name'] as String? ?? '',
              error: s['error'] as String? ?? 'Failed',
            ),
      ],
    );
  }
  final String status;
  final String? error;

  /// Files that failed; the other files of the operation were changed.
  final List<StepFailure> failures;

  /// Files in the operation.
  final int steps;

  /// Files already changed.
  final int done;

  /// Ids of the files that failed.
  Set<String> get failedIds => {for (final f in failures) f.mediaId};

  /// Some files changed (done or partial): lists must be refreshed.
  bool get changedSome => status == 'done' || status == 'partial';

  /// Editor: path of the new copy.
  final String? created;

  bool get active => status == 'pending' || status == 'running';
  bool get ok => status == 'done';
}

// ─── Photo editor ──────────────────────────────────────────────────────────

/// Crop rectangle as fractions (0-1) of the displayed (oriented) photo.
class CropRect {
  const CropRect(this.x, this.y, this.w, this.h);
  static const full = CropRect(0, 0, 1, 1);
  final double x;
  final double y;
  final double w;
  final double h;

  bool get isFullFrame => x < 0.001 && y < 0.001 && w > 0.999 && h > 0.999;

  @override
  bool operator ==(Object other) => other is CropRect && other.x == x && other.y == y && other.w == w && other.h == h;
  @override
  int get hashCode => Object.hash(x, y, w, h);
  @override
  String toString() => 'CropRect($x, $y, $w, $h)';
}

enum CropHandle { nw, ne, sw, se }

class Aspect {
  const Aspect(this.label, this.ratio);
  final String label;

  /// Landscape ratio (width / height); null = free.
  final double? ratio;
}

const aspects = [
  Aspect('Free', null),
  Aspect('1:1', 1),
  Aspect('4:3', 4 / 3),
  Aspect('3:2', 3 / 2),
  Aspect('16:9', 16 / 9),
  Aspect('5:4', 5 / 4),
];

const minCropSize = 0.03;
double _clamp(double v, double min, double max) => math.min(max, math.max(min, v));

/// Largest centered rectangle with this pixel ratio.
CropRect fitAspect(double? ratio, int width, int height) {
  if (ratio == null) return CropRect.full;
  final imageRatio = width / height;
  if (ratio > imageRatio) {
    final h = imageRatio / ratio;
    return CropRect(0, (1 - h) / 2, 1, h);
  }
  final w = ratio / imageRatio;
  return CropRect((1 - w) / 2, 0, w, 1);
}

CropRect moveCrop(CropRect r, double dx, double dy) =>
    CropRect(_clamp(r.x + dx, 0, 1 - r.w), _clamp(r.y + dy, 0, 1 - r.h), r.w, r.h);

/// Drags one corner to (px, py) while the opposite one stays put, keeping the
/// pixel ratio when one is set and staying inside the photo.
CropRect resizeCrop(CropRect r, CropHandle handle, double px, double py, double? ratio, int width, int height) {
  final left = handle == CropHandle.nw || handle == CropHandle.sw;
  final top = handle == CropHandle.nw || handle == CropHandle.ne;
  final ax = left ? r.x + r.w : r.x;
  final ay = top ? r.y + r.h : r.y;
  final maxW = left ? ax : 1 - ax;
  final maxH = top ? ay : 1 - ay;
  var w = _clamp(left ? ax - px : px - ax, minCropSize, maxW);
  var h = _clamp(top ? ay - py : py - ay, minCropSize, maxH);
  if (ratio != null) {
    final k = width / (ratio * height);
    if (w * k >= h) {
      h = w * k;
    } else {
      w = h / k;
    }
    if (w > maxW) {
      w = maxW;
      h = w * k;
    }
    if (h > maxH) {
      h = maxH;
      w = h / k;
    }
  }
  return CropRect(left ? ax - w : ax, top ? ay - h : ay, w, h);
}

/// Pixel size of a crop, as the server computes it.
({int width, int height}) cropPixelSize(CropRect r, int width, int height) =>
    (width: math.max(1, (r.w * width).round()), height: math.max(1, (r.h * height).round()));

enum ResizeMode {
  none('Keep size'),
  width('Width'),
  height('Height'),
  longSide('Long side'),
  percent('Percent');

  const ResizeMode(this.label);
  final String label;
}

/// Output size after resizing; never larger than the crop. Width and height
/// modes keep the aspect ratio.
({int width, int height}) outputSize(int width, int height, ResizeMode mode, num value) {
  if (mode == ResizeMode.none || value <= 0) return (width: width, height: height);
  final scale = switch (mode) {
    ResizeMode.percent => value / 100,
    ResizeMode.width => value / width,
    ResizeMode.height => value / height,
    ResizeMode.longSide => value / math.max(width, height),
    ResizeMode.none => 1.0,
  };
  final s = math.min(1.0, math.max(0.0, scale.toDouble()));
  return (width: math.max(1, (width * s).round()), height: math.max(1, (height * s).round()));
}

/// Body of `POST /media/:id/edit`, or null when nothing would change.
Map<String, dynamic>? buildEditRequest(CropRect crop, ResizeMode mode, num value) {
  double round(double v) => (v * 1e6).round() / 1e6;
  final body = <String, dynamic>{
    if (!crop.isFullFrame)
      'crop': {
        'x': round(crop.x),
        'y': round(crop.y),
        'width': round(math.min(crop.w, 1 - crop.x)),
        'height': round(math.min(crop.h, 1 - crop.y)),
      },
    if (mode == ResizeMode.percent) 'resize': {'percent': value.clamp(1, 100)},
    if (mode == ResizeMode.width) 'resize': {'width': math.max(16, value.round())},
    if (mode == ResizeMode.height) 'resize': {'height': math.max(16, value.round())},
    if (mode == ResizeMode.longSide) 'resize': {'longSide': math.max(16, value.round())},
  };
  return body.isEmpty ? null : body;
}
