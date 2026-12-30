import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TestOutcome } from '@takeproof/contracts';
import type { RunTestItem } from '../core/models';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { RunProgressComponent } from './run-progress.component';

const ALL_OUTCOMES: TestOutcome[] = [
  'passed',
  'passed-on-retry',
  'failed',
  'expected-failure',
  'skipped',
];

describe('RunProgressComponent', () => {
  it('represents each outcome with text and not only colour', async () => {
    await TestBed.configureTestingModule({
      imports: [RunProgressComponent],
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    }).compileComponents();

    const fixture = TestBed.createComponent(RunProgressComponent);
    const items: RunTestItem[] = ALL_OUTCOMES.map((outcome, idx) => ({
      testId: `test-${idx}`,
      title: `Case ${outcome}`,
      projectName: 'chromium',
      status: outcome,
      durationMs: 120,
    }));

    fixture.componentRef.setInput('activeRun', {
      runId: 'generate-123',
      kind: 'generate',
      status: 'running',
      startedAt: '2026-01-01T00:00:00.000Z',
      testsDir: '/tests',
      totalTests: 5,
      completedTests: 5,
      passed: 2,
      failed: 1,
      skipped: 1,
      expectedFailure: 1,
      logs: ['Line 1'],
    });
    fixture.componentRef.setInput('testItems', items);
    fixture.componentRef.setInput('logs', ['Line 1']);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const seenLabels = new Set<string>();
    const seenSymbols = new Set<string>();

    for (const outcome of ALL_OUTCOMES) {
      const badge = el.querySelector(`[data-testid="outcome-badge-${outcome}"]`);
      expect(badge).toBeTruthy();
      const text = badge!.querySelector('.badge-text')?.textContent?.trim() ?? '';
      const symbol = badge!.querySelector('.badge-symbol')?.textContent?.trim() ?? '';
      expect(text.length).toBeGreaterThan(0);
      expect(symbol.length).toBeGreaterThan(0);
      seenLabels.add(text);
      seenSymbols.add(symbol);
    }

    // Every outcome has a distinct text label and distinct non-colour symbol
    expect(seenLabels.size).toBe(ALL_OUTCOMES.length);
    expect(seenSymbols.size).toBe(ALL_OUTCOMES.length);
  });
});
