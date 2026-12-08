import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/organize.dart';
import '../widgets/plan_flow.dart';
import '../widgets/thumb.dart';

/// Crops and / or resizes a photo into a new JPEG next to the original
/// (`name_edit.jpg`), keeping its metadata. The original is never changed.
/// Pops with the path of the new copy when it was saved.
class PhotoEditorScreen extends StatefulWidget {
  const PhotoEditorScreen({super.key, required this.media});
  final MediaItem media;

  @override
  State<PhotoEditorScreen> createState() => _PhotoEditorScreenState();
}

enum _DragKind { move, nw, ne, sw, se }

class _PhotoEditorScreenState extends State<PhotoEditorScreen> {
  CropRect _rect = CropRect.full;
  Aspect _aspect = aspects.first;
  bool _portrait = false;
  ResizeMode _mode = ResizeMode.none;
  final _value = TextEditingController(text: '2048');

  _DragKind? _drag;
  Offset _dragStart = Offset.zero;
  CropRect _dragRect = CropRect.full;

  int get _w => widget.media.width ?? 1;
  int get _h => widget.media.height ?? 1;
  double? get _ratio => _aspect.ratio == null ? null : (_portrait ? 1 / _aspect.ratio! : _aspect.ratio);
  num get _resizeValue => num.tryParse(_value.text) ?? 0;

  @override
  void dispose() {
    _value.dispose();
    super.dispose();
  }

  void _setAspect(Aspect a, {bool? portrait}) {
    setState(() {
      _aspect = a;
      if (portrait != null) _portrait = portrait;
      _rect = fitAspect(_ratio, _w, _h);
    });
  }

  void _reset() => setState(() {
    _aspect = aspects.first;
    _portrait = false;
    _rect = CropRect.full;
    _mode = ResizeMode.none;
  });

  void _setMode(ResizeMode mode) {
    final crop = cropPixelSize(_rect, _w, _h);
    final suggested = switch (mode) {
      ResizeMode.width => crop.width ~/ 2,
      ResizeMode.height => crop.height ~/ 2,
      ResizeMode.longSide => 2048,
      ResizeMode.percent => 50,
      ResizeMode.none => null,
    };
    setState(() {
      _mode = mode;
      if (suggested != null) _value.text = '$suggested';
    });
  }

  // ── Gestures (positions as fractions of the photo) ──

  Offset _fraction(Offset local, Size size) => Offset(local.dx / size.width, local.dy / size.height);

  void _onPanStart(DragStartDetails d, Size size) {
    final p = d.localPosition;
    final r = _rect;
    final corners = {
      _DragKind.nw: Offset(r.x, r.y),
      _DragKind.ne: Offset(r.x + r.w, r.y),
      _DragKind.sw: Offset(r.x, r.y + r.h),
      _DragKind.se: Offset(r.x + r.w, r.y + r.h),
    };
    _DragKind? hit;
    var best = 36.0; // touch radius in logical pixels
    corners.forEach((kind, c) {
      final dist = (Offset(c.dx * size.width, c.dy * size.height) - p).distance;
      if (dist < best) {
        best = dist;
        hit = kind;
      }
    });
    final f = _fraction(p, size);
    if (hit == null && f.dx >= r.x && f.dx <= r.x + r.w && f.dy >= r.y && f.dy <= r.y + r.h) hit = _DragKind.move;
    _drag = hit;
    _dragStart = f;
    _dragRect = r;
  }

  void _onPanUpdate(DragUpdateDetails d, Size size) {
    final kind = _drag;
    if (kind == null) return;
    final f = _fraction(d.localPosition, size);
    setState(() {
      _rect = kind == _DragKind.move
          ? moveCrop(_dragRect, f.dx - _dragStart.dx, f.dy - _dragStart.dy)
          : resizeCrop(_dragRect, CropHandle.values.byName(kind.name), f.dx, f.dy, _ratio, _w, _h);
    });
  }

  Future<void> _save() async {
    final body = buildEditRequest(_rect, _mode, _resizeValue);
    if (body == null) return;
    final api = context.read<ApiClient>();
    final op = await previewAndApply(
      context,
      applyLabel: 'Save copy',
      request: (dryRun) => api.editPhoto(widget.media.id, body, dryRun: dryRun),
    );
    if (op != null && op.ok && mounted) Navigator.of(context).pop(op.created ?? '');
  }

  @override
  Widget build(BuildContext context) {
    final crop = cropPixelSize(_rect, _w, _h);
    final out = outputSize(crop.width, crop.height, _mode, _resizeValue);
    final hasChanges = buildEditRequest(_rect, _mode, _resizeValue) != null;
    final resized = out.width != crop.width || out.height != crop.height;
    final theme = Theme.of(context);

    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Crop and resize'),
        actions: [
          TextButton(onPressed: _reset, child: const Text('Reset')),
          TextButton(onPressed: hasChanges ? _save : null, child: const Text('Save copy')),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Center(
                child: AspectRatio(
                  aspectRatio: _w / _h,
                  child: LayoutBuilder(
                    builder: (context, box) {
                      final size = box.biggest;
                      return GestureDetector(
                        onPanStart: (d) => _onPanStart(d, size),
                        onPanUpdate: (d) => _onPanUpdate(d, size),
                        onPanEnd: (_) => _drag = null,
                        child: Stack(
                          fit: StackFit.expand,
                          clipBehavior: Clip.none,
                          children: [
                            MediaThumb(media: widget.media, size: ThumbSize.large, fit: BoxFit.fill, showBadges: false),
                            CustomPaint(painter: _CropPainter(_rect, theme.colorScheme.primary)),
                          ],
                        ),
                      );
                    },
                  ),
                ),
              ),
            ),
          ),
          Material(
            color: theme.colorScheme.surface,
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          for (final a in aspects)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: ChoiceChip(
                                label: Text(a.label),
                                selected: _aspect == a,
                                onSelected: (_) => _setAspect(a),
                              ),
                            ),
                          IconButton(
                            tooltip: _portrait ? 'Portrait' : 'Landscape',
                            onPressed: _aspect.ratio == null || _aspect.ratio == 1
                                ? null
                                : () => _setAspect(_aspect, portrait: !_portrait),
                            icon: Icon(_portrait ? Icons.crop_portrait : Icons.crop_landscape),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<ResizeMode>(
                            initialValue: _mode,
                            decoration: const InputDecoration(labelText: 'Resize', isDense: true),
                            items: [for (final m in ResizeMode.values) DropdownMenuItem(value: m, child: Text(m.label))],
                            onChanged: (m) => _setMode(m ?? ResizeMode.none),
                          ),
                        ),
                        if (_mode != ResizeMode.none) ...[
                          const SizedBox(width: 12),
                          SizedBox(
                            width: 120,
                            child: TextField(
                              controller: _value,
                              keyboardType: TextInputType.number,
                              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                              decoration: InputDecoration(
                                labelText: _mode == ResizeMode.percent ? 'Percent' : 'Pixels',
                                suffixText: _mode == ResizeMode.percent ? '%' : 'px',
                                isDense: true,
                              ),
                              onChanged: (_) => setState(() {}),
                            ),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      resized
                          ? '${crop.width} × ${crop.height}  →  ${out.width} × ${out.height} px'
                          : '${crop.width} × ${crop.height} px',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.titleSmall,
                    ),
                    Text(
                      _mode == ResizeMode.width || _mode == ResizeMode.height
                          ? 'The other side follows the aspect ratio. Photos are never enlarged.'
                          : 'Saved as a new JPEG next to the original, with the same metadata.',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.outline),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Darkens outside the crop and draws its border, thirds and corner handles.
class _CropPainter extends CustomPainter {
  _CropPainter(this.rect, this.color);
  final CropRect rect;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final r = Rect.fromLTWH(rect.x * size.width, rect.y * size.height, rect.w * size.width, rect.h * size.height);
    final shade = Path()
      ..fillType = PathFillType.evenOdd
      ..addRect(Offset.zero & size)
      ..addRect(r);
    canvas.drawPath(shade, Paint()..color = Colors.black.withValues(alpha: 0.55));

    final line = Paint()
      ..color = Colors.white70
      ..strokeWidth = 0.8;
    for (var i = 1; i < 3; i++) {
      final x = r.left + r.width * i / 3;
      final y = r.top + r.height * i / 3;
      canvas.drawLine(Offset(x, r.top), Offset(x, r.bottom), line);
      canvas.drawLine(Offset(r.left, y), Offset(r.right, y), line);
    }
    canvas.drawRect(
      r,
      Paint()
        ..color = Colors.white
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
    final handle = Paint()..color = color;
    for (final c in [r.topLeft, r.topRight, r.bottomLeft, r.bottomRight]) {
      canvas.drawCircle(c, 9, Paint()..color = Colors.white);
      canvas.drawCircle(c, 7, handle);
    }
  }

  @override
  bool shouldRepaint(_CropPainter old) => old.rect != rect || old.color != color;
}
