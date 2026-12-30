import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_FETCH, type FetchFn } from '../core/api.client';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { FolderBrowserComponent } from './folder-browser.component';

describe('FolderBrowserComponent', () => {
  it('navigates, goes up and accepts a typed path', async () => {
    const responses: Record<
      string,
      { currentPath: string; parentPath: string | null; folders: string[] }
    > = {
      '': { currentPath: '/workspace', parentPath: '/', folders: ['alpha', 'beta'] },
      '/workspace/alpha': {
        currentPath: '/workspace/alpha',
        parentPath: '/workspace',
        folders: ['nested'],
      },
      '/workspace': { currentPath: '/workspace', parentPath: '/', folders: ['alpha', 'beta'] },
      '/custom/path': { currentPath: '/custom/path', parentPath: '/custom', folders: [] },
    };

    const mockFetch: FetchFn = async (input) => {
      const url = new URL(String(input), 'http://127.0.0.1');
      const requestedPath = url.searchParams.get('path') ?? '';
      const payload = responses[requestedPath] ?? {
        currentPath: requestedPath,
        parentPath: '/',
        folders: [],
      };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await TestBed.configureTestingModule({
      imports: [FolderBrowserComponent],
      providers: [
        provideZonelessChangeDetection(),
        ...provideTakeproofTransloco(),
        { provide: API_FETCH, useValue: mockFetch },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FolderBrowserComponent);
    const selectedPaths: string[] = [];
    fixture.componentInstance.folderSelected.subscribe((p) => selectedPaths.push(p));

    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const folderButtons = Array.from(el.querySelectorAll('.folder-item')) as HTMLButtonElement[];
    expect(folderButtons.map((b) => b.textContent?.trim())).toEqual([
      expect.stringContaining('alpha'),
      expect.stringContaining('beta'),
    ]);

    // Navigate into subfolder "alpha"
    folderButtons[0]!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(fixture.componentInstance.currentPath()).toBe('/workspace/alpha');

    // Go up one level
    const upBtn = el.querySelector('[data-testid="folder-up-btn"]') as HTMLButtonElement;
    upBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(fixture.componentInstance.currentPath()).toBe('/workspace');

    // Type a custom path and navigate
    const pathInput = el.querySelector('[data-testid="folder-path-input"]') as HTMLInputElement;
    pathInput.value = '/custom/path';
    pathInput.dispatchEvent(new Event('input'));
    const goBtn = el.querySelector('[data-testid="folder-go-btn"]') as HTMLButtonElement;
    goBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(fixture.componentInstance.currentPath()).toBe('/custom/path');

    // Choose folder
    const chooseBtn = el.querySelector('[data-testid="folder-choose-btn"]') as HTMLButtonElement;
    chooseBtn.click();
    expect(selectedPaths).toEqual(['/custom/path']);
  });
});
