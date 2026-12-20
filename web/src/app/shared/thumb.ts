import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Media } from '../core/models';
import { DurationPipe } from './format';

/** Square (or natural) thumbnail with lazy loading and a placeholder while the worker generates it. */
@Component({
  selector: 'app-thumb',
  imports: [DurationPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!failed()) {
      <img
        [src]="src()"
        [alt]="media().name"
        loading="lazy"
        decoding="async"
        (error)="onError()"
      />
    } @else {
      <div class="placeholder" [title]="'Thumbnail not ready: ' + media().name">
        <span>{{ media().type === 'video' ? '▶' : '◻' }}</span>
      </div>
    }
    @if (media().type === 'video') {
      <span class="badge">▶ {{ media().durationSec | duration }}</span>
    } @else if (media().motionPhoto) {
      <span class="badge" title="Motion photo">◉</span>
    }
    @if (media().favorite) {
      <span class="fav" title="Favorite">★</span>
    }
    @if (media().duplicate) {
      <span class="version copy" title="Same content as another file">Copy</span>
    } @else if (media().similar) {
      <span class="version similar" title="There is a better version of this photo">Similar</span>
    } @else if (media().hasCopies) {
      <span class="version best" title="Other files have the same content; this is the original">Original</span>
    } @else if (media().hasSimilar) {
      <span class="version best" title="The best version of this photo; there are similar ones">Best</span>
    }
  `,
  styles: `
    :host { position: relative; display: block; overflow: hidden; background: var(--surface-2); }
    img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .placeholder { width: 100%; height: 100%; display: grid; place-items: center; color: var(--muted); font-size: 1.5rem; }
    .badge { position: absolute; right: 6px; top: 6px; font-size: .75rem; padding: 2px 6px; border-radius: 6px; background: rgb(0 0 0 / .55); color: #fff; }
    .version { position: absolute; left: 6px; bottom: 6px; font-size: .72rem; font-weight: 600; padding: 2px 7px; border-radius: 6px; color: #14060a; }
    .version.copy { background: var(--danger); }
    .version.similar { background: #e5b35c; }
    .version.best { background: var(--ok); }
    .fav { position: absolute; left: 6px; top: 4px; color: #ffd54f; text-shadow: 0 1px 2px rgb(0 0 0 / .6); }
  `,
})
export class Thumb {
  readonly media = input.required<Media>();
  readonly size = input<'small' | 'medium' | 'large'>('medium');
  private readonly retries = signal(0);
  readonly failed = signal(false);

  readonly src = computed(() => {
    const url = this.media().thumbs[this.size()];
    const n = this.retries();
    return n ? `${url}&r=${n}` : url;
  });

  /** Thumbnails may still be generating: retry a couple of times, then show a placeholder. */
  onError(): void {
    if (this.retries() < 2) {
      setTimeout(() => this.retries.update((n) => n + 1), 3000 * (this.retries() + 1));
    } else {
      this.failed.set(true);
    }
  }
}
