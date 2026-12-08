import { Observable, switchMap, takeWhile, timer } from 'rxjs';
import { ApiService } from './api.service';
import { OperationDetail } from './models';

const ACTIVE = new Set(['pending', 'running']);

/** Polls an operation until it finishes; emits every state, the last one included. */
export function watchOperation(api: ApiService, id: string, everyMs = 1000): Observable<OperationDetail> {
  return timer(0, everyMs).pipe(
    switchMap(() => api.operation(id)),
    takeWhile((op) => ACTIVE.has(op.status), true),
  );
}

export function isActive(status: string): boolean {
  return ACTIVE.has(status);
}
