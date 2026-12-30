import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { GalleryComponent, type GalleryImage } from './gallery.component';

const SAMPLE_IMAGES: GalleryImage[] = [
  {
    src: '/api/evidence/file?file=01-step.png',
    fileName: '01-step.png',
    label: 'Step 1',
    alt: 'Checkout — Step 1 (1/3)',
  },
  {
    src: '/api/evidence/file?file=02-step.png',
    fileName: '02-step.png',
    label: 'Step 2',
    alt: 'Checkout — Step 2 (2/3)',
  },
  {
    src: '/api/evidence/file?file=03-step.png',
    fileName: '03-step.png',
    label: 'Step 3',
    alt: 'Checkout — Step 3 (3/3)',
  },
];

describe('GalleryComponent', () => {
  it('order, keyboard and alternative text', async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryComponent],
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    }).compileComponents();

    const fixture = TestBed.createComponent(GalleryComponent);
    fixture.componentRef.setInput('images', SAMPLE_IMAGES);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const gallery = el.querySelector('.gallery') as HTMLElement;

    // Preserves order in thumbnails and starts on image 1
    const thumbs = Array.from(el.querySelectorAll('.gallery-thumb-btn')).map((b) =>
      b.textContent?.trim(),
    );
    expect(thumbs).toEqual(['1. Step 1', '2. Step 2', '3. Step 3']);

    let img = el.querySelector('.gallery-main-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('01-step.png');
    expect(img.getAttribute('alt')).toBe('Checkout — Step 1 (1/3)');

    // Navigate forward via ArrowRight keyboard event
    gallery.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    img = el.querySelector('.gallery-main-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('02-step.png');
    expect(img.getAttribute('alt')).toBe('Checkout — Step 2 (2/3)');

    // Navigate forward via Next button
    const nextBtn = el.querySelector('[data-testid="gallery-next-btn"]') as HTMLButtonElement;
    nextBtn.click();
    await fixture.whenStable();
    img = el.querySelector('.gallery-main-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('03-step.png');
    expect(img.getAttribute('alt')).toBe('Checkout — Step 3 (3/3)');

    // Navigate back via ArrowLeft keyboard event
    gallery.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    img = el.querySelector('.gallery-main-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('02-step.png');
  });
});
