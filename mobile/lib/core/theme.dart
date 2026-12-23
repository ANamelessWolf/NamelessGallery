import 'dart:ui' show lerpDouble;

import 'package:flutter/material.dart';

/// Design tokens shared with the web app (docs/design.md).
abstract final class Hud {
  static const bg = Color(0xFF0A0B0E);
  static const surface = Color(0xFF121419);
  static const surface2 = Color(0xFF1A1D24);
  static const border = Color(0xFF2A2E37);
  static const text = Color(0xFFECEDEF);
  static const muted = Color(0xFF8D919B);
  static const accent = Color(0xFFFF7A1A);
  static const accentSoft = Color(0x1FFF7A1A);
  static const onAccent = Color(0xFF1A0C02);
  static const ok = Color(0xFF3DDC84);
  static const danger = Color(0xFFFF5A4E);
  static const warn = Color(0xFFFFC94D);

  static const titleFont = 'BarlowCondensed';
  static const bodyFont = 'Barlow';

  /// Size of the cut corner of panels.
  static const cut = 10.0;
  static const radius = 8.0;
}

/// Rounded rectangle whose bottom-right corner is cut at 45°: the panel
/// shape of the app (cards, sheets, stat tiles).
class CutCornerBorder extends OutlinedBorder {
  const CutCornerBorder({super.side, this.radius = Hud.radius, this.cut = Hud.cut});
  final double radius;
  final double cut;

  Path _path(Rect r) {
    final rr = radius.clamp(0.0, r.shortestSide / 2);
    final c = cut.clamp(0.0, r.shortestSide / 2);
    return Path()
      ..moveTo(r.left + rr, r.top)
      ..lineTo(r.right - rr, r.top)
      ..arcToPoint(Offset(r.right, r.top + rr), radius: Radius.circular(rr))
      ..lineTo(r.right, r.bottom - c)
      ..lineTo(r.right - c, r.bottom)
      ..lineTo(r.left + rr, r.bottom)
      ..arcToPoint(Offset(r.left, r.bottom - rr), radius: Radius.circular(rr))
      ..lineTo(r.left, r.top + rr)
      ..arcToPoint(Offset(r.left + rr, r.top), radius: Radius.circular(rr))
      ..close();
  }

  @override
  Path getOuterPath(Rect rect, {TextDirection? textDirection}) => _path(rect);

  @override
  Path getInnerPath(Rect rect, {TextDirection? textDirection}) => _path(rect.deflate(side.strokeInset));

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {
    if (side.style == BorderStyle.none || side.width == 0) return;
    canvas.drawPath(_path(rect.deflate(side.width / 2)), side.toPaint());
  }

  @override
  CutCornerBorder copyWith({BorderSide? side, double? radius, double? cut}) =>
      CutCornerBorder(side: side ?? this.side, radius: radius ?? this.radius, cut: cut ?? this.cut);

  @override
  ShapeBorder scale(double t) => CutCornerBorder(side: side.scale(t), radius: radius * t, cut: cut * t);

  @override
  ShapeBorder? lerpFrom(ShapeBorder? a, double t) => a is CutCornerBorder
      ? CutCornerBorder(
          side: BorderSide.lerp(a.side, side, t),
          radius: lerpDouble(a.radius, radius, t)!,
          cut: lerpDouble(a.cut, cut, t)!,
        )
      : super.lerpFrom(a, t);

  @override
  ShapeBorder? lerpTo(ShapeBorder? b, double t) => b is CutCornerBorder
      ? CutCornerBorder(
          side: BorderSide.lerp(side, b.side, t),
          radius: lerpDouble(radius, b.radius, t)!,
          cut: lerpDouble(cut, b.cut, t)!,
        )
      : super.lerpTo(b, t);

  @override
  bool operator ==(Object other) =>
      other is CutCornerBorder && other.side == side && other.radius == radius && other.cut == cut;

  @override
  int get hashCode => Object.hash(side, radius, cut);
}

TextStyle _title(double size, {FontWeight weight = FontWeight.w700, double spacing = 0.4}) =>
    TextStyle(fontFamily: Hud.titleFont, fontSize: size, fontWeight: weight, letterSpacing: spacing);

ThemeData buildTheme() {
  const scheme = ColorScheme.dark(
    primary: Hud.accent,
    onPrimary: Hud.onAccent,
    primaryContainer: Color(0xFF3A1D07),
    onPrimaryContainer: Hud.accent,
    secondary: Hud.accent,
    onSecondary: Hud.onAccent,
    secondaryContainer: Color(0xFF2B1A0D),
    onSecondaryContainer: Hud.accent,
    tertiary: Hud.warn,
    onTertiary: Hud.onAccent,
    error: Hud.danger,
    onError: Hud.onAccent,
    surface: Hud.surface,
    onSurface: Hud.text,
    onSurfaceVariant: Hud.muted,
    surfaceContainerLowest: Hud.bg,
    surfaceContainerLow: Hud.surface,
    surfaceContainer: Hud.surface,
    surfaceContainerHigh: Hud.surface2,
    surfaceContainerHighest: Hud.surface2,
    outline: Hud.muted,
    outlineVariant: Hud.border,
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, fontFamily: Hud.bodyFont);
  final text = base.textTheme.copyWith(
    displaySmall: _title(34),
    headlineLarge: _title(30),
    headlineMedium: _title(26),
    headlineSmall: _title(22),
    titleLarge: _title(21, spacing: 0.6),
    titleMedium: base.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
  );
  const borderSide = BorderSide(color: Hud.border);
  final inputBorder = OutlineInputBorder(borderRadius: BorderRadius.circular(Hud.radius), borderSide: borderSide);
  return base.copyWith(
    scaffoldBackgroundColor: Hud.bg,
    canvasColor: Hud.bg,
    textTheme: text,
    dividerTheme: const DividerThemeData(color: Hud.border, space: 1),
    appBarTheme: AppBarTheme(
      backgroundColor: Hud.bg,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      titleTextStyle: _title(22, spacing: 1).copyWith(color: Hud.text),
      shape: const Border(bottom: borderSide),
    ),
    cardTheme: const CardThemeData(
      color: Hud.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: CutCornerBorder(side: borderSide),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Hud.surface2,
      selectedColor: Hud.accentSoft,
      checkmarkColor: Hud.accent,
      // Selected chips are marked by their orange border and text, not a check.
      showCheckmark: false,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Hud.radius)),
      side: WidgetStateBorderSide.resolveWith(
        (states) => BorderSide(color: states.contains(WidgetState.selected) ? Hud.accent : Hud.border),
      ),
      labelStyle: TextStyle(
        fontFamily: Hud.bodyFont,
        fontWeight: FontWeight.w500,
        color: WidgetStateColor.resolveWith((states) => states.contains(WidgetState.selected) ? Hud.accent : Hud.text),
      ),
      iconTheme: const IconThemeData(color: Hud.accent, size: 18),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Hud.surface2,
      border: inputBorder,
      enabledBorder: inputBorder,
      focusedBorder: inputBorder.copyWith(borderSide: const BorderSide(color: Hud.accent, width: 1.5)),
      hintStyle: const TextStyle(color: Hud.muted),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Hud.radius)),
        textStyle: const TextStyle(fontFamily: Hud.bodyFont, fontWeight: FontWeight.w600),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Hud.radius)),
        side: borderSide,
      ),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: Hud.accent,
      foregroundColor: Hud.onAccent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Hud.surface,
      surfaceTintColor: Colors.transparent,
      shape: const CutCornerBorder(side: borderSide, radius: 12, cut: 14),
      titleTextStyle: _title(22).copyWith(color: Hud.text),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Hud.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(14)),
        side: borderSide,
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Hud.surface2,
      contentTextStyle: const TextStyle(color: Hud.text, fontFamily: Hud.bodyFont),
      actionTextColor: Hud.accent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Hud.radius), side: const BorderSide(color: Hud.accent)),
    ),
    navigationRailTheme: NavigationRailThemeData(
      backgroundColor: Hud.bg,
      indicatorColor: Hud.accentSoft,
      selectedIconTheme: const IconThemeData(color: Hud.accent),
      unselectedIconTheme: const IconThemeData(color: Hud.muted),
      selectedLabelTextStyle: _title(14, weight: FontWeight.w600, spacing: 1).copyWith(color: Hud.accent),
      unselectedLabelTextStyle: _title(14, weight: FontWeight.w600, spacing: 1).copyWith(color: Hud.muted),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Hud.accent),
    listTileTheme: const ListTileThemeData(iconColor: Hud.muted),
  );
}
