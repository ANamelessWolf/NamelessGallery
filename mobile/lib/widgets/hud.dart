import 'package:flutter/material.dart';

import '../core/theme.dart';

/// The app's mark: an orange slash next to the two-line wordmark.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 30});
  final double size;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      CustomPaint(size: Size(size * 0.75, size), painter: _SlashPainter()),
      SizedBox(width: size * 0.3),
      Text(
        'NAMELESS\nGALLERY',
        style: TextStyle(
          fontFamily: Hud.titleFont,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.5,
          height: 0.95,
          letterSpacing: 0.8,
          color: Hud.text,
        ),
      ),
    ],
  );
}

class _SlashPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width;
    final path = Path()
      ..moveTo(w * 0.375, 0)
      ..lineTo(w, 0)
      ..lineTo(w * 0.625, s.height)
      ..lineTo(0, s.height)
      ..close();
    canvas.drawPath(path, Paint()..color = Hud.accent);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Small uppercase label of the archive-terminal look.
class HudLabel extends StatelessWidget {
  const HudLabel(this.text, {super.key, this.color = Hud.muted, this.size = 11.5});
  final String text;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Text(
    text.toUpperCase(),
    style: TextStyle(
      fontFamily: Hud.titleFont,
      fontWeight: FontWeight.w500,
      fontSize: size,
      letterSpacing: 1.8,
      color: color,
    ),
  );
}

/// Small square that shows a state: online (green), busy (orange), offline (red).
class StatusDot extends StatelessWidget {
  const StatusDot({super.key, this.color = Hud.ok, this.size = 8});
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(1)),
  );
}

/// Orange slant that opens a section heading.
class SectionSlash extends StatelessWidget {
  const SectionSlash({super.key, this.height = 20});
  final double height;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size(height * 0.55, height), painter: _SlashPainter());
}

/// Section heading: orange slash, uppercase title, a muted detail and
/// optional actions at the end.
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.title, {super.key, this.detail, this.trailing, this.padding = const EdgeInsets.fromLTRB(16, 20, 16, 10)});
  final String title;
  final String? detail;
  final Widget? trailing;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Padding(
    padding: padding,
    child: Row(
      children: [
        const SectionSlash(),
        const SizedBox(width: 10),
        Text(
          title.toUpperCase(),
          style: const TextStyle(
            fontFamily: Hud.titleFont,
            fontWeight: FontWeight.w700,
            fontSize: 20,
            letterSpacing: 1.4,
            color: Hud.text,
          ),
        ),
        const SizedBox(width: 10),
        // The detail takes the free space, so the actions sit at the end.
        Expanded(
          child: Text(detail ?? '', overflow: TextOverflow.ellipsis, style: const TextStyle(color: Hud.muted, fontSize: 13)),
        ),
        ?trailing,
      ],
    ),
  );
}

/// Panel with the bottom-right corner cut; orange border when [active].
class HudPanel extends StatelessWidget {
  const HudPanel({
    super.key,
    required this.child,
    this.active = false,
    this.padding = const EdgeInsets.all(14),
    this.onTap,
    this.color = Hud.surface,
  });
  final Widget child;
  final bool active;
  final EdgeInsets padding;
  final VoidCallback? onTap;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final shape = CutCornerBorder(side: BorderSide(color: active ? Hud.accent : Hud.border));
    return Material(
      color: active ? Color.alphaBlend(Hud.accentSoft, color) : color,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        customBorder: shape,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}

/// Stat tile: orange icon, big number, label.
class StatTile extends StatelessWidget {
  const StatTile({super.key, required this.icon, required this.value, required this.label, this.onTap, this.active = false});
  final IconData icon;
  final String value;
  final String label;
  final VoidCallback? onTap;
  final bool active;

  @override
  Widget build(BuildContext context) => HudPanel(
    active: active,
    onTap: onTap,
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, color: Hud.accent, size: 22),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              value,
              style: const TextStyle(fontFamily: Hud.titleFont, fontWeight: FontWeight.w700, fontSize: 22, height: 1.05),
            ),
            HudLabel(label, size: 10.5),
          ],
        ),
      ],
    ),
  );
}

/// Decorative warning stripes.
class HazardStripes extends StatelessWidget {
  const HazardStripes({super.key, this.width = 44, this.height = 16});
  final double width;
  final double height;

  @override
  Widget build(BuildContext context) =>
      ClipRect(child: CustomPaint(size: Size(width, height), painter: _StripesPainter()));
}

class _StripesPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size s) {
    final paint = Paint()..color = Hud.accent;
    const step = 11.0;
    const band = 5.5;
    for (var x = -s.height; x < s.width + s.height; x += step) {
      canvas.drawPath(
        Path()
          ..moveTo(x + s.height * 0.6, 0)
          ..lineTo(x + s.height * 0.6 + band, 0)
          ..lineTo(x + band, s.height)
          ..lineTo(x, s.height)
          ..close(),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
