import { Directive, ElementRef, OnDestroy, OnInit, inject, input, output } from '@angular/core';

/** Emits `reached` when the host element scrolls into view (place it after a list). */
@Directive({ selector: '[appInfiniteScroll]' })
export class InfiniteScroll implements OnInit, OnDestroy {
  readonly rootMargin = input('800px');
  readonly reached = output<void>();
  private readonly el = inject(ElementRef<HTMLElement>);
  private observer?: IntersectionObserver;

  ngOnInit(): void {
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) this.reached.emit();
      },
      { rootMargin: this.rootMargin() },
    );
    this.observer.observe(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
