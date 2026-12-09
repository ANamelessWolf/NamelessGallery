import { firstValueFrom, lastValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { MediaEvents } from '../core/media-events';
import { watchOperation } from '../core/operation-watch';
import { Plan } from '../core/models';

/** Confirmation text for a delete preview, or the reason nothing can be deleted. */
export function deleteConfirmation(plan: Plan): { message: string; canDelete: boolean } {
  const active = plan.items.filter((i) => !i.skipped && i.to);
  if (!plan.writable) {
    return { canDelete: false, message: 'The library is read-only (MEDIA_MODE=ro). Set MEDIA_MODE=rw in .env to delete files.' };
  }
  if (!active.length) return { canDelete: false, message: plan.items[0]?.skipped ?? 'Nothing to delete.' };
  const trash = active[0].to!.path.split('/')[0];
  const what = active.length === 1 ? `"${active[0].name}"` : `${active.length} files`;
  const skipped = plan.items.length - active.length;
  return {
    canDelete: true,
    message:
      `Delete ${what}?\n\n` +
      `${active.length === 1 ? 'It is' : 'They are'} moved to the "${trash}" folder of the library, not erased. ` +
      `You can undo it in Organize → History, or empty "${trash}" in Explorer.` +
      (skipped ? `\n\n${skipped} file(s) will be skipped.` : ''),
  };
}

/**
 * Preview, confirm, delete and wait. Returns true when files were moved to
 * the trash; they disappear from every loaded list.
 */
export async function deleteMedia(api: ApiService, events: MediaEvents, ids: string[]): Promise<boolean> {
  try {
    const preview = await firstValueFrom(api.deleteMedia(ids));
    const { message, canDelete } = deleteConfirmation(preview.plan);
    if (!canDelete) {
      alert(message);
      return false;
    }
    if (!confirm(message)) return false;
    const result = await firstValueFrom(api.deleteMedia(ids, true));
    if (!result.operationId) return false;
    const op = await lastValueFrom(watchOperation(api, result.operationId));
    const done = op.steps.filter((s) => s.status === 'done').map((s) => s.mediaId);
    events.markDeleted(done);
    if (op.status !== 'done') {
      const error = op.steps.find((s) => s.error)?.error ?? op.error ?? op.status;
      alert(`Some files could not be deleted: ${error}`);
    }
    return done.length > 0;
  } catch (err) {
    alert((err as { error?: { message?: string }; message?: string }).error?.message ?? (err as Error).message ?? 'Delete failed');
    return false;
  }
}
