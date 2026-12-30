import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ProposalDocument } from '@takeproof/contracts';
import { ApiClient } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { FailuresComponent } from './failures.component';

const PROPOSAL = {
  id: 'prop-1',
  testTitle: 'saves',
  filePath: 'tests/a.pw.ts',
  line: 3,
  diffHash: 'hash',
  diff: '',
  confidence: 'high',
  score: 90,
  reasons: [{ code: 'match.role', params: { value: 'button' } }],
  alternatives: [],
  affectedTests: ['saves'],
  editable: false,
  nonEditableReason: 'Frame locators cannot be edited automatically',
  nonEditable: { code: 'edit.frame', params: {} },
  status: 'pending',
} as unknown as ProposalDocument;

async function setUp(lastRunSession: string, repairResults: unknown[] = []) {
  const calls: unknown[][] = [];
  const record =
    (name: string, result: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return result;
    };
  await TestBed.configureTestingModule({
    imports: [FailuresComponent],
    providers: [
      provideZonelessChangeDetection(),
      ...provideTakeproofTransloco(),
      {
        provide: ApiClient,
        useValue: {
          getSessions: async () => ({
            sessions: [
              { id: 's1', name: 'admin', origin: 'http://a' },
              { id: 's2', name: 'guest', origin: 'http://a' },
            ],
          }),
          getFailures: async () => ({ outputDir: null, failures: [] }),
          getProposals: async () => ({ proposals: [PROPOSAL] }),
          startRepair: async (...args: unknown[]) => {
            calls.push(['repair', ...args]);
            return repairResults.shift() ?? { proposals: [], outcomes: [] };
          },
          tryProposalCandidate: record('try', { passedAll: true, runsPassed: 3 }),
          applyProposal: record('apply', { verifiedCount: 1 }),
        },
      },
      {
        provide: EventsService,
        useValue: {
          whenReady: async () => {},
          activeProject: () => ({ testsDir: '/tests' }),
          lastRunSession: signal(lastRunSession),
        },
      },
    ],
  }).compileComponents();
  TestBed.inject(LanguageService).setLanguage('es');
  const fixture = TestBed.createComponent(FailuresComponent);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const select = el.querySelector<HTMLSelectElement>('[data-testid="repair-session-select"]');
  return { fixture, el, select, calls };
}

async function repairTryAndApply(component: FailuresComponent): Promise<void> {
  await component.startRepair();
  await component.tryCandidate('prop-1', 'x');
  await component.applyProposal(PROPOSAL);
}

describe('FailuresComponent', () => {
  it('repairs, tries and applies with the session of the last run or the chosen one', async () => {
    const { fixture, select, calls } = await setUp('guest');
    expect(select?.value).toBe('guest');
    await repairTryAndApply(fixture.componentInstance);
    expect(calls).toEqual([
      ['repair', { testsDir: '/tests', sessionName: 'guest' }],
      ['try', 'prop-1', { locatorExpression: 'x', sessionName: 'guest' }],
      ['apply', 'prop-1', 'hash', 'guest'],
    ]);

    calls.length = 0;
    select!.value = '';
    select!.dispatchEvent(new Event('change'));
    await repairTryAndApply(fixture.componentInstance);
    expect(calls).toEqual([
      ['repair', { testsDir: '/tests' }],
      ['try', 'prop-1', { locatorExpression: 'x' }],
      ['apply', 'prop-1', 'hash', undefined],
    ]);
  });

  it('does not choose a session that was deleted after the run', async () => {
    const { fixture, select, calls } = await setUp('deleted');
    expect(select?.value).toBe('');
    await fixture.componentInstance.startRepair();
    expect(calls).toEqual([['repair', { testsDir: '/tests' }]]);
  });

  it('explains proposals in the chosen language', async () => {
    const { el } = await setUp('');
    expect(el.textContent).toContain('Mismo rol: button');
    expect(el.textContent).toContain('marcos');
    expect(el.textContent).not.toContain('match.role');
    expect(el.textContent).not.toContain('Frame locators');
  });

  it('asks before trying a sensitive candidate, and sends exactly that one', async () => {
    const test = { projectName: '', file: 'tests/a.pw.ts', titlePath: ['deletes'] };
    const pending = {
      testTitle: 'deletes',
      status: 'needs-confirmation',
      test,
      selectorText: 'old',
      explanation: { code: 'confirm.sensitive', params: { name: 'Borrar' } },
      pendingCandidate: { locatorExpression: 'new', confidence: 'medium', score: 80 },
    };
    const failed = {
      testTitle: 'deletes',
      status: 'trial-failed',
      test,
      explanation: { code: 'trialFailed', params: { passed: 1, total: 3 } },
    };
    const { fixture, el, calls } = await setUp('guest', [
      { proposals: [], outcomes: [pending] },
      { proposals: [], outcomes: [failed] },
    ]);
    const cards = () => el.querySelectorAll('[data-testid="pending-candidate-card"]');
    await fixture.componentInstance.startRepair();
    await fixture.whenStable();
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain('Borrar');
    expect(cards()[0]!.textContent).toContain('3 veces');
    expect(calls).toHaveLength(1);

    cards()[0]!.querySelector<HTMLButtonElement>('[data-testid="confirm-candidate-btn"]')!.click();
    await fixture.whenStable();
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
    expect(calls[1]).toEqual([
      'repair',
      {
        testsDir: '/tests',
        sessionName: 'guest',
        confirmed: { test, locatorExpression: 'new' },
      },
    ]);
    expect(cards()).toHaveLength(0);
    expect(el.textContent).toContain('superó 1 de 3');
  });
});
