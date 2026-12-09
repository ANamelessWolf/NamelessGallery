import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { Media, NO_SUBCATEGORY } from '../core/models';
import { MediaEvents } from '../core/media-events';
import { ViewerService } from '../core/viewer.service';
import { deleteMedia } from './delete-media';
import { BulkEdit } from './bulk-edit';
import { PhotoEditor } from './photo-editor';
import { BytesPipe, DurationPipe, TakenAtPipe } from './format';

/** Full-screen viewer: photo (1600 px) or video, with an info panel. */
@Component({
  selector: 'app-viewer',
  imports: [RouterLink, TakenAtPipe, BytesPipe, DurationPipe, BulkEdit, PhotoEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './viewer.html',
  styleUrl: './viewer.scss',
})
export class Viewer {
  private readonly viewer = inject(ViewerService);
  private readonly api = inject(ApiService);
  private readonly events = inject(MediaEvents);
  readonly deleting = signal(false);
  readonly state = this.viewer.state;
  readonly current = computed(() => {
    const s = this.state();
    return s ? s.items[s.index] : null;
  });
  readonly hasPrev = computed(() => (this.state()?.index ?? 0) > 0);
  readonly hasNext = computed(() => {
    const s = this.state();
    return !!s && s.index < s.items.length - 1;
  });
  readonly showInfo = signal(true);
  /** Id of a video this browser cannot decode (e.g. HEVC without system support). */
  readonly unplayable = signal<string | null>(null);
  /** Fresh details (duplicates count, Windows path) for the current item. */
  readonly details = signal<Media | null>(null);
  readonly noSub = NO_SUBCATEGORY;
  readonly editing = signal(false);
  readonly cropping = signal(false);
  /** Bumped after an edit to fetch the item again. */
  private readonly reloadTick = signal(0);

  constructor() {
    effect((onCleanup) => {
      const m = this.current();
      this.reloadTick();
      this.details.set(null);
      if (!m) return;
      const sub = this.api.mediaItem(m.id).subscribe((d) => this.details.set(d));
      onCleanup(() => sub.unsubscribe());
    });
  }

  readonly media = computed(() => this.details() ?? this.current());

  /** Some browsers load an HEVC file but cannot decode its picture: no width. */
  checkDecodable(event: Event, id: string): void {
    const video = event.target as HTMLVideoElement;
    if (video.videoWidth === 0) this.unplayable.set(id);
  }
  readonly copied = signal(false);

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      // Clipboard needs a secure context (https or localhost); the path stays selectable.
    }
  }

  onCropped(saved: boolean): void {
    this.cropping.set(false);
    if (saved) this.reloadTick.update((n) => n + 1);
  }

  async delete(m: Media): Promise<void> {
    this.deleting.set(true);
    const deleted = await deleteMedia(this.api, this.events, [m.id]);
    this.deleting.set(false);
    if (deleted) this.viewer.remove([m.id]);
  }

  onEdited(ran: boolean): void {
    this.editing.set(false);
    if (ran) this.reloadTick.update((n) => n + 1);
  }

  close(): void {
    this.viewer.close();
  }

  prev(): void {
    this.viewer.go(-1);
  }

  next(): void {
    this.viewer.go(1);
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!this.state() || this.editing() || this.cropping()) return;
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (event.key === 'Escape') this.close();
    else if (event.key === 'ArrowLeft') this.prev();
    else if (event.key === 'ArrowRight') this.next();
    else if (event.key === 'i') this.showInfo.update((v) => !v);
  }
}
