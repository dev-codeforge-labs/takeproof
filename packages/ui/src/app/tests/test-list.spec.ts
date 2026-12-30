import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { DiscoveredTest } from '@takeproof/contracts';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { TestListComponent } from './test-list.component';

const SAMPLE_TESTS: DiscoveredTest[] = [
  {
    id: 't1',
    title: 'Checkout flow completes',
    titlePath: ['Checkout', 'Checkout flow completes'],
    tags: ['@smoke'],
    tickets: ['PROJ-101'],
    projectName: 'chromium',
    file: 'tests/checkout.spec.ts',
    line: 10,
  },
  {
    id: 't2',
    title: 'Login redirect works',
    titlePath: ['Auth', 'Login redirect works'],
    tags: [],
    tickets: ['PROJ-202'],
    projectName: 'firefox',
    file: 'tests/auth.spec.ts',
    line: 20,
  },
  {
    id: 't3',
    title: 'Checkout coupon applies',
    titlePath: ['Checkout', 'Checkout coupon applies'],
    tags: [],
    tickets: ['PROJ-101'],
    projectName: 'firefox',
    file: 'tests/checkout.spec.ts',
    line: 35,
  },
];

describe('TestListComponent', () => {
  it('combines filters and keeps the selection', async () => {
    await TestBed.configureTestingModule({
      imports: [TestListComponent],
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    }).compileComponents();

    const fixture = TestBed.createComponent(TestListComponent);
    let currentSelection: ReadonlySet<string> = new Set(['t2']);
    fixture.componentRef.setInput('tests', SAMPLE_TESTS);
    fixture.componentRef.setInput('selectedIds', currentSelection);
    fixture.componentInstance.selectionChange.subscribe((next) => {
      currentSelection = next;
      fixture.componentRef.setInput('selectedIds', currentSelection);
    });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;

    // Combine ticket filter (PROJ-101) + project filter (chromium) + search ('completes')
    const ticketSelect = el.querySelector(
      '[data-testid="test-ticket-filter"]',
    ) as HTMLSelectElement;
    ticketSelect.value = 'PROJ-101';
    ticketSelect.dispatchEvent(new Event('change'));

    const projectSelect = el.querySelector(
      '[data-testid="test-project-filter"]',
    ) as HTMLSelectElement;
    projectSelect.value = 'chromium';
    projectSelect.dispatchEvent(new Event('change'));

    const searchInput = el.querySelector('[data-testid="test-search-input"]') as HTMLInputElement;
    searchInput.value = 'completes';
    searchInput.dispatchEvent(new Event('input'));

    await fixture.whenStable();

    // Only t1 is visible now, while t2 remains selected outside current filter!
    const rows = el.querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0]!.textContent).toContain('Checkout flow completes');

    const hiddenCount = el.querySelector('[data-testid="hidden-selected-count"]');
    expect(hiddenCount).toBeTruthy();
    expect(hiddenCount!.textContent).toContain('1');

    // Selecting visible t1 keeps hidden selection t2 intact
    const checkbox = rows[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.click();
    await fixture.whenStable();

    expect(currentSelection.has('t1')).toBe(true);
    expect(currentSelection.has('t2')).toBe(true);
    expect(currentSelection.size).toBe(2);
  });
});
