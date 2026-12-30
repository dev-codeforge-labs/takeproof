import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DiffViewComponent } from './diff-view.component';

describe('DiffViewComponent', () => {
  it('marks changes with text and symbols, and shows code as text', async () => {
    await TestBed.configureTestingModule({
      imports: [DiffViewComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(DiffViewComponent);
    const maliciousDiff = [
      '--- a/tests/login.spec.ts',
      '+++ b/tests/login.spec.ts',
      '@@ -10,3 +10,3 @@',
      '   await page.goto("/login");',
      '-  await page.locator("<script>alert(1)</script>").click();',
      '+  await page.getByRole("button", { name: "<script>alert(1)</script>" }).click();',
      '   await expect(page).toHaveURL("/home");',
    ].join('\n');

    fixture.componentRef.setInput('diff', maliciousDiff);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;

    // Must render code strictly as text — ZERO <script> element in the DOM
    expect(el.querySelector('script')).toBeNull();
    expect(el.textContent).toContain('<script>alert(1)</script>');

    // Removed line carries both '-' symbol and non-colour 'DEL' text label
    const delLine = el.querySelector('[data-diff-kind="del"]');
    expect(delLine).toBeTruthy();
    expect(delLine!.querySelector('.diff-gutter')?.textContent?.trim()).toBe('-');
    expect(delLine!.querySelector('.diff-badge')?.textContent?.trim()).toBe('DEL');
    expect(delLine!.querySelector('.diff-code')?.textContent).toContain(
      '<script>alert(1)</script>',
    );

    // Added line carries both '+' symbol and non-colour 'ADD' text label
    const addLine = el.querySelector('[data-diff-kind="add"]');
    expect(addLine).toBeTruthy();
    expect(addLine!.querySelector('.diff-gutter')?.textContent?.trim()).toBe('+');
    expect(addLine!.querySelector('.diff-badge')?.textContent?.trim()).toBe('ADD');
    expect(addLine!.querySelector('.diff-code')?.textContent).toContain('getByRole');
  });
});
