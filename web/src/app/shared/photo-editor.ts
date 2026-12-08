import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ApiService } from '../core/api.service';
import { EditRequest, Media, OperationDetail, Plan } from '../core/models';
import { watchOperation } from '../core/operation-watch';
import { errorMessage } from './bulk-edit';
import {
  ASPECTS,
  Aspect,
  Handle,
  Rect,
  ResizeMode,
  cropSize,
  effectiveRatio,
  fitAspect,
  isFullFrame,
  moveRect,
  outputSize,
  resizeRect,
} from './editor.model';
import { PlanView } from './plan-view';

interface Drag {
  kind: 'move' | Handle;
  startX: number;
  startY: number;
  start: Rect;
}

/**
 * Crop and resize a photo. The result is a new JPEG next to the original
 * (name_edit.jpg) with all its metadata; the original is never modified.
 */
@Component({
  selector: 'app-photo-editor',
  imports: [FormsModule, PlanView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="close()"></div>
    <section class="dialog editor" role="dialog" aria-modal="true" aria-labelledby="editor-title">
      <header>
        <h2 id="editor-title">Crop and resize</h2>
        <button type="button" class="icon" (click)="close()" aria-label="Close">✕</button>
      </header>

      @if (!plan()) {
        <div class="stage" #stage [style.--ar]="width() / height()">
          <img [src]="media().thumbs.large" [alt]="media().name" draggable="false" />
          @let r = rect();
          <div class="shade" [style.left.%]="0" [style.top.%]="0" [style.width.%]="100" [style.height.%]="r.y * 100"></div>
          <div class="shade" [style.left.%]="0" [style.top.%]="(r.y + r.h) * 100" [style.width.%]="100" [style.height.%]="(1 - r.y - r.h) * 100"></div>
          <div class="shade" [style.left.%]="0" [style.top.%]="r.y * 100" [style.width.%]="r.x * 100" [style.height.%]="r.h * 100"></div>
          <div class="shade" [style.left.%]="(r.x + r.w) * 100" [style.top.%]="r.y * 100" [style.width.%]="(1 - r.x - r.w) * 100" [style.height.%]="r.h * 100"></div>
          <div
            class="crop"
            [style.left.%]="r.x * 100"
            [style.top.%]="r.y * 100"
            [style.width.%]="r.w * 100"
            [style.height.%]="r.h * 100"
            (pointerdown)="startDrag($event, 'move')"
          >
            <span class="grid"></span>
            @for (h of handles; track h) {
              <span class="handle" [class]="h" (pointerdown)="startDrag($event, h)"></span>
            }
          </div>
        </div>

        <div class="controls">
          <div class="aspects" role="group" aria-label="Aspect ratio">
            @for (a of aspects; track a.label) {
              <button type="button" class="chip" [class.active]="aspect() === a" (click)="setAspect(a)">{{ a.label }}</button>
            }
            <span class="sep"></span>
            <button type="button" class="chip" [class.active]="!portrait()" [disabled]="!aspect().ratio || aspect().ratio === 1" (click)="setPortrait(false)">Landscape</button>
            <button type="button" class="chip" [class.active]="portrait()" [disabled]="!aspect().ratio || aspect().ratio === 1" (click)="setPortrait(true)">Portrait</button>
            <button type="button" class="chip" (click)="reset()">Reset</button>
          </div>

          <div class="resize">
            <label>
              Resize
              <select [ngModel]="resizeMode()" (ngModelChange)="resizeMode.set($event)">
                <option value="none">Keep size</option>
                <option value="percent">Percent</option>
                <option value="longSide">Long side (px)</option>
                <option value="width">Width (px)</option>
                <option value="height">Height (px)</option>
              </select>
            </label>
            @if (resizeMode() !== 'none') {
              <label>
                {{ resizeMode() === 'percent' ? 'Percent' : 'Pixels' }}
                <input type="number" min="1" [max]="resizeMode() === 'percent' ? 100 : null" [ngModel]="resizeValue()" (ngModelChange)="resizeValue.set(+$event)" />
              </label>
            }
            <p class="size">
              {{ crop().width }} × {{ crop().height }}
              @if (output().width !== crop().width) {
                → <strong>{{ output().width }} × {{ output().height }}</strong>
              }
              <span class="muted small">(original {{ width() }} × {{ height() }}; never enlarged)</span>
            </p>
          </div>
        </div>

        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <footer>
          <span class="muted small grow">Saved as a new JPEG next to the original, with all its metadata.</span>
          <button type="button" class="btn" (click)="close()">Cancel</button>
          <button type="button" class="btn primary" [disabled]="busy() || !hasChanges()" (click)="preview()">Preview</button>
        </footer>
      } @else {
        <app-plan-view [plan]="plan()!" />
        @if (operation(); as op) {
          <p>
            Operation <strong>{{ op.status }}</strong>
            @if (op.steps[0]?.error) {
              <span class="error">: {{ op.steps[0].error }}</span>
            }
          </p>
        }
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <footer>
          @if (!operation()) {
            <button type="button" class="btn" (click)="plan.set(null)">Back</button>
            <button type="button" class="btn primary" [disabled]="busy() || !canApply()" (click)="apply()">Save copy</button>
          } @else {
            <button type="button" class="btn primary" (click)="close()">Close</button>
          }
        </footer>
      }
    </section>
  `,
  styleUrls: ['./dialog.scss', './photo-editor.scss'],
})
export class PhotoEditor {
  private readonly api = inject(ApiService);
  readonly media = input.required<Media>();
  /** Emits true when a copy was saved. */
  readonly closed = output<boolean>();
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');

  readonly aspects = ASPECTS;
  readonly handles: Handle[] = ['nw', 'ne', 'sw', 'se'];
  readonly aspect = signal<Aspect>(ASPECTS[0]);
  readonly portrait = signal(false);
  readonly rect = signal<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  readonly resizeMode = signal<ResizeMode>('none');
  readonly resizeValue = signal(2048);

  readonly width = computed(() => this.media().width ?? 1);
  readonly height = computed(() => this.media().height ?? 1);
  readonly ratio = computed(() => effectiveRatio(this.aspect(), this.portrait()));
  readonly crop = computed(() => cropSize(this.rect(), this.width(), this.height()));
  readonly output = computed(() => outputSize(this.crop().width, this.crop().height, this.resizeMode(), this.resizeValue()));
  readonly hasChanges = computed(() => !isFullFrame(this.rect()) || this.output().width !== this.crop().width);

  readonly plan = signal<Plan | null>(null);
  readonly operation = signal<OperationDetail | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  private drag: Drag | null = null;
  private watch?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.watch?.unsubscribe());
  }

  setAspect(a: Aspect): void {
    this.aspect.set(a);
    this.rect.set(fitAspect(this.ratio(), this.width(), this.height()));
  }

  setPortrait(portrait: boolean): void {
    this.portrait.set(portrait);
    this.rect.set(fitAspect(this.ratio(), this.width(), this.height()));
  }

  reset(): void {
    this.aspect.set(ASPECTS[0]);
    this.portrait.set(false);
    this.rect.set({ x: 0, y: 0, w: 1, h: 1 });
    this.resizeMode.set('none');
  }

  startDrag(event: PointerEvent, kind: Drag['kind']): void {
    event.preventDefault();
    event.stopPropagation();
    const point = this.toFraction(event);
    if (!point) return;
    this.drag = { kind, startX: point.x, startY: point.y, start: this.rect() };
  }

  @HostListener('document:pointermove', ['$event'])
  onMove(event: PointerEvent): void {
    if (!this.drag) return;
    const p = this.toFraction(event);
    if (!p) return;
    const d = this.drag;
    if (d.kind === 'move') this.rect.set(moveRect(d.start, p.x - d.startX, p.y - d.startY));
    else this.rect.set(resizeRect(d.start, d.kind, p.x, p.y, this.ratio(), this.width(), this.height()));
  }

  @HostListener('document:pointerup')
  onUp(): void {
    this.drag = null;
  }

  private toFraction(event: PointerEvent): { x: number; y: number } | null {
    const el = this.stage()?.nativeElement;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  }

  private request(): EditRequest {
    const r = this.rect();
    const req: EditRequest = {};
    if (!isFullFrame(r)) {
      const round = (v: number) => Math.round(v * 1e6) / 1e6;
      req.crop = { x: round(r.x), y: round(r.y), width: round(Math.min(r.w, 1 - r.x)), height: round(Math.min(r.h, 1 - r.y)) };
    }
    if (this.resizeMode() === 'percent') req.resize = { percent: Math.min(100, Math.max(1, this.resizeValue())) };
    const px = Math.max(16, Math.round(this.resizeValue()));
    if (this.resizeMode() === 'longSide') req.resize = { longSide: px };
    if (this.resizeMode() === 'width') req.resize = { width: px };
    if (this.resizeMode() === 'height') req.resize = { height: px };
    return req;
  }

  canApply(): boolean {
    const p = this.plan();
    return !!p && p.writable && p.counts.skipped === 0;
  }

  preview(): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.editMedia(this.media().id, this.request()).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.plan.set(r.plan);
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  apply(): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.editMedia(this.media().id, this.request(), true).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.plan.set(r.plan);
        if (r.operationId) this.watch = watchOperation(this.api, r.operationId).subscribe((op) => this.operation.set(op));
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit(this.operation()?.status === 'done');
  }
}
