import { Component, computed, inject, input, signal } from '@angular/core';
import { LanguageService } from '../core/language.service';

export interface GalleryImage {
  src: string;
  fileName: string;
  alt: string;
  label?: string;
  sizeBytes?: number;
}

@Component({
  selector: 'tp-gallery',
  standalone: true,
  template: `
    @if (images().length > 0) {
      <div
        class="gallery"
        tabindex="0"
        role="region"
        [attr.aria-label]="lang.t('summary.screenshots')"
        (keydown)="onKeydown($event)"
      >
        @if (activeImage(); as img) {
          <figure class="gallery-stage">
            <img class="gallery-main-img" [src]="img.src" [alt]="img.alt" loading="lazy" />
            <figcaption class="gallery-caption">
              <span>{{ img.label || img.fileName }}</span>
              <span class="muted"> ({{ safeIndex() + 1 }} / {{ images().length }}) </span>
            </figcaption>
          </figure>
        }

        @if (images().length > 1) {
          <div class="gallery-controls">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="gallery-prev-btn"
              [disabled]="safeIndex() <= 0"
              (click)="previous()"
            >
              &larr; {{ lang.t('ui.evidence.previousImage') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="gallery-next-btn"
              [disabled]="safeIndex() >= images().length - 1"
              (click)="next()"
            >
              {{ lang.t('ui.evidence.nextImage') }} &rarr;
            </button>
          </div>

          <ol class="gallery-thumbs" role="list">
            @for (img of images(); track img.fileName; let i = $index) {
              <li>
                <button
                  type="button"
                  class="gallery-thumb-btn"
                  [class.active]="i === safeIndex()"
                  [attr.aria-current]="i === safeIndex() ? 'true' : null"
                  (click)="selectIndex(i)"
                >
                  {{ i + 1 }}. {{ img.label || img.fileName }}
                </button>
              </li>
            }
          </ol>
        }
      </div>
    }
  `,
})
export class GalleryComponent {
  readonly lang = inject(LanguageService);

  readonly images = input.required<GalleryImage[]>();
  readonly currentIndex = signal<number>(0);

  readonly safeIndex = computed<number>(() => {
    const list = this.images();
    if (list.length === 0) return 0;
    return Math.min(Math.max(0, this.currentIndex()), list.length - 1);
  });

  readonly activeImage = computed<GalleryImage | null>(() => {
    const list = this.images();
    if (list.length === 0) return null;
    return list[this.safeIndex()] ?? null;
  });

  selectIndex(index: number): void {
    const max = Math.max(0, this.images().length - 1);
    this.currentIndex.set(Math.min(Math.max(0, index), max));
  }

  previous(): void {
    this.selectIndex(this.safeIndex() - 1);
  }

  next(): void {
    this.selectIndex(this.safeIndex() + 1);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.previous();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.next();
    }
  }
}
