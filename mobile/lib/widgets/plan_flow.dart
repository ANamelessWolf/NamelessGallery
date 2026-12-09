import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../core/organize.dart';

/// Preview -> apply -> wait, the flow every write follows (see docs/operations.md).
///
/// `request(true)` asks for the preview plan; when the user confirms,
/// `request(false)` queues the operation, which is polled until it ends.
/// Returns the finished operation, or null when cancelled or nothing ran.
Future<OperationState?> previewAndApply(
  BuildContext context, {
  required Future<PlanResult> Function(bool dryRun) request,
  String applyLabel = 'Apply',
  String title = 'Preview',
  String? note,
  bool destructive = false,
}) async {
  final api = context.read<ApiClient>();
  final messenger = ScaffoldMessenger.of(context);
  final PlanResult preview;
  try {
    preview = await _withProgress(context, 'Preparing preview…', () => request(true));
  } catch (e) {
    messenger.showSnackBar(SnackBar(content: Text('$e')));
    return null;
  }
  if (!context.mounted) return null;

  final confirmed = await showDialog<bool>(
    context: context,
    builder: (_) => _PlanDialog(
      plan: preview.plan,
      applyLabel: applyLabel,
      title: title,
      note: note,
      destructive: destructive,
    ),
  );
  if (confirmed != true || !context.mounted) return null;

  try {
    final op = await _withProgress(context, 'Applying…', () async {
      final result = await request(false);
      final id = result.operationId;
      if (id == null) throw ApiException('Nothing to do');
      return api.waitForOperation(id);
    });
    if (!op.ok && context.mounted) {
      if (op.failures.isEmpty) {
        messenger.showSnackBar(
          SnackBar(content: Text('Finished with status "${op.status}"${op.error == null ? '' : ': ${op.error}'}')),
        );
      } else {
        await showFailures(context, op);
      }
    }
    return op;
  } catch (e) {
    messenger.showSnackBar(SnackBar(content: Text('$e')));
    return null;
  }
}

/// Lists the files an operation could not change, with the reason for each.
/// The other files were changed (each file is applied on its own).
Future<void> showFailures(BuildContext context, OperationState op) {
  final n = op.failures.length;
  final done = op.steps - n;
  return showDialog<void>(
    context: context,
    builder: (context) {
      final theme = Theme.of(context);
      return AlertDialog(
        title: Text(done > 0 ? '$n of ${op.steps} files could not be changed' : 'No file could be changed'),
        content: SizedBox(
          width: double.maxFinite,
          child: ListView(
            shrinkWrap: true,
            children: [
              if (done > 0)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text('The other $done ${done == 1 ? 'file was' : 'files were'} changed.'),
                ),
              for (final f in op.failures)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(f.name, style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.bold)),
                      Text(
                        // ExifTool appends the container path: noise on a phone.
                        f.error.replaceFirst(RegExp(r' - /media/.*$'), ''),
                        style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        actions: [FilledButton(onPressed: () => Navigator.pop(context), child: const Text('OK'))],
      );
    },
  );
}

Future<T> _withProgress<T>(BuildContext context, String label, Future<T> Function() task) async {
  final navigator = Navigator.of(context, rootNavigator: true);
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => PopScope(
      canPop: false,
      child: AlertDialog(
        content: Row(
          children: [
            const CircularProgressIndicator(),
            const SizedBox(width: 20),
            Expanded(child: Text(label)),
          ],
        ),
      ),
    ),
  );
  try {
    return await task();
  } finally {
    navigator.pop();
  }
}

class _PlanDialog extends StatelessWidget {
  const _PlanDialog({
    required this.plan,
    required this.applyLabel,
    required this.title,
    required this.note,
    required this.destructive,
  });
  final Plan plan;
  final String applyLabel;
  final String title;
  final String? note;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final warnings = plan.allWarnings;
    final moves = plan.items.where((i) => i.to != null && i.skipped == null).toList();
    final skipped = plan.items.where((i) => i.skipped != null).toList();
    final canApply = plan.writable && plan.hasWork;
    return AlertDialog(
      title: Text(title),
      content: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(plan.summary, style: theme.textTheme.titleSmall),
            if (note != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(note!)),
            const SizedBox(height: 8),
            Text('${plan.metadata} metadata change(s) · ${plan.moves} move(s) · ${plan.skipped} skipped'),
            for (final m in moves.take(5)) ...[
              const SizedBox(height: 8),
              Text(m.from, style: theme.textTheme.bodySmall),
              Text('→ ${m.to}', style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.bold)),
            ],
            for (final s in skipped.take(3))
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text('${s.name}: ${s.skipped}', style: theme.textTheme.bodySmall),
              ),
            for (final w in warnings)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text('⚠ $w', style: TextStyle(color: theme.colorScheme.error)),
              ),
            if (!plan.writable)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  'The server is read-only (MEDIA_MODE=ro). Set MEDIA_MODE=rw in .env to apply changes.',
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(
          style: destructive ? FilledButton.styleFrom(backgroundColor: theme.colorScheme.error) : null,
          onPressed: canApply ? () => Navigator.pop(context, true) : null,
          child: Text(applyLabel),
        ),
      ],
    );
  }
}
