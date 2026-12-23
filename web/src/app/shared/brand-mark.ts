import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The app's mark: an orange slash next to the two-line wordmark (docs/design.md). */
@Component({
  selector: 'app-brand-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="slash" viewBox="0 0 24 32" aria-hidden="true"><polygon points="9,0 24,0 15,32 0,32" /></svg>
    @if (!compact()) {
      <span class="word">Nameless<br />Gallery</span>
    }
  `,
  styles: `
    :host { display: inline-flex; align-items: center; gap: 10px; }
    .slash { height: 34px; width: auto; fill: var(--accent); }
    .word { font-family: var(--font-title); font-weight: 700; font-size: 1.15rem; line-height: .95; text-transform: uppercase; letter-spacing: .04em; color: var(--text); }
  `,
})
export class BrandMark {
  readonly compact = input(false);
}
