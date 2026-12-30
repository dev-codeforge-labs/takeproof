import { describe, expect, it } from 'vitest';
import type { ElementDescriptor, ElementFingerprint } from '@takeproof/contracts';
import { rankRepairCandidates, textSimilarity, parseSelectorHints } from './ranking.js';

function makeEl(overrides: Partial<ElementDescriptor> = {}): ElementDescriptor {
  return {
    role: 'button',
    accessibleName: 'Save invoice',
    label: '',
    placeholder: '',
    title: '',
    testId: 'save-invoice',
    id: 'save-btn',
    tag: 'button',
    stableClasses: ['btn', 'primary-action'],
    visibleText: 'Save invoice',
    container: 'New invoice',
    positionAmongEquals: 0,
    normalizedLocator: "getByRole('button', { name: 'Save invoice' })",
    ...overrides,
  };
}

function makeFingerprint(el: ElementDescriptor): ElementFingerprint {
  return {
    key: 'fp-1',
    projectRoot: '/proj',
    testId: 't1',
    file: 'pages/invoice.page.ts',
    line: 10,
    selectorText: "locator('#save-btn')",
    action: 'click',
    order: 0,
    element: el,
    updatedAt: '2026-12-27T10:00:00.000Z',
  };
}

describe('repair candidate ranking', () => {
  it('scores calculated by hand', () => {
    // Reference has: testId (30) + role (20) + accessibleName (25) + container (10) + tag/classes (5) = 90 total weight
    const refEl = makeEl({
      testId: 'save-invoice',
      role: 'button',
      accessibleName: 'Save',
      container: 'New invoice',
      tag: 'button',
      stableClasses: ['primary'],
    });
    const fp = makeFingerprint(refEl);

    // Candidate matches testId (30) + role (20) + container (10) + tag (2.5) + class (2.5) = 65;
    // accessibleName 'Store' vs 'Save': levenshtein('save','store') = 3, max=5, sim = 1 - 3/5 = 0.4 => 25 * 0.4 = 10
    // Obtained = 75 / 90 * 100 = 83.33
    const cand = makeEl({
      testId: 'save-invoice',
      role: 'button',
      accessibleName: 'Store',
      visibleText: 'Store',
      container: 'New invoice',
      tag: 'button',
      stableClasses: ['primary'],
      normalizedLocator: "getByRole('button', { name: 'Store' })",
    });

    expect(textSimilarity('Save', 'Store')).toBeCloseTo(0.4, 5);
    const out = rankRepairCandidates({
      candidates: [cand],
      failedSelector: "locator('#save-btn')",
      action: 'click',
      fingerprint: fp,
    });
    expect(out.best?.score).toBe(83.33);
    expect(out.best?.confidence).toBe('medium');
  });

  it('limits of each confidence level, just above and just below', () => {
    // Reference with only testId (30) + role (20) + accessibleName (25) + container (10) + tag (5) = 90
    const fp = makeFingerprint(
      makeEl({
        testId: 'btn-a',
        role: 'button',
        accessibleName: 'Save report',
        container: 'Toolbar',
        tag: 'button',
        stableClasses: [],
      }),
    );

    // Exact match -> 100; runner-up -> 85 (gap 15) => HIGH
    const c100 = makeEl({
      testId: 'btn-a',
      role: 'button',
      accessibleName: 'Save report',
      container: 'Toolbar',
      tag: 'button',
      stableClasses: [],
      normalizedLocator: "getByTestId('btn-a')",
    });
    const cGap15 = makeEl({
      testId: 'btn-a',
      role: 'button',
      accessibleName: 'Save report',
      container: 'Other',
      tag: 'div',
      stableClasses: [],
      normalizedLocator: "getByRole('button', { name: 'Save report' })",
    });
    // cGap15 score = (30+20+25)/90*100 = 83.33 => gap = 16.67 >= 15 => HIGH
    const highRes = rankRepairCandidates({
      candidates: [cGap15, c100],
      failedSelector: "locator('#old')",
      fingerprint: fp,
    });
    expect(highRes.best?.confidence).toBe('high');
    expect(highRes.best?.locatorExpression).toBe("getByTestId('btn-a')");

    // Order independence check (P5.S3 acceptance criterion)
    const reversed = rankRepairCandidates({
      candidates: [c100, cGap15],
      failedSelector: "locator('#old')",
      fingerprint: fp,
    });
    expect(reversed.candidates.map((c) => c.locatorExpression)).toEqual(
      highRes.candidates.map((c) => c.locatorExpression),
    );

    // Score 88.89 vs 77.78 (gap 11.11 < 15 but >= 10) => MEDIUM (just below high gap)
    const cNoContainer = makeEl({
      testId: 'btn-a',
      role: 'button',
      accessibleName: 'Save report',
      container: 'Other',
      tag: 'button',
      stableClasses: [],
      normalizedLocator: "getByRole('button', { name: 'A' })",
    });
    const cDiffName = makeEl({
      testId: 'btn-a',
      role: 'button',
      accessibleName: 'Save repor!',
      container: 'Other',
      tag: 'div',
      stableClasses: [],
      normalizedLocator: "getByRole('button', { name: 'B' })",
    });
    const medRes = rankRepairCandidates({
      candidates: [cNoContainer, cDiffName],
      failedSelector: "locator('#old')",
      fingerprint: fp,
    });
    expect(medRes.best?.confidence).not.toBe('high');
  });

  it('without a fingerprint never reaches high', () => {
    const cand = makeEl({
      testId: 'save-invoice',
      role: 'button',
      accessibleName: 'Save invoice',
      normalizedLocator: "getByTestId('save-invoice')",
    });
    const out = rankRepairCandidates({
      candidates: [cand],
      failedSelector: "getByTestId('save-invoice')",
      action: 'click',
    });
    expect(out.best?.score).toBe(100);
    expect(out.best?.confidence).toBe('medium');
  });

  it('a tie is never high or medium', () => {
    const fp = makeFingerprint(makeEl());
    const c1 = makeEl({
      normalizedLocator: "getByRole('button', { name: 'Save invoice' }).nth(0)",
    });
    const c2 = makeEl({
      normalizedLocator: "getByRole('button', { name: 'Save invoice' }).nth(1)",
    });
    const out = rankRepairCandidates({
      candidates: [c1, c2],
      failedSelector: "locator('#save-btn')",
      fingerprint: fp,
    });
    expect(out.best?.score).toBe(100);
    expect(out.best?.confidence).toBe('low');
    expect(out.best?.eligibleForAutoTrial).toBe(false);
  });

  it('"Save" replaced by "Delete" is not a candidate for automatic trial in the six languages', () => {
    const fp = makeFingerprint(
      makeEl({
        testId: 'action-btn',
        accessibleName: 'Save',
        visibleText: 'Save',
      }),
    );

    const riskyLabels = [
      'Delete',
      'Eliminar',
      'Supprimer',
      'Löschen',
      'Elimina',
      'Apagar',
      'Pay now',
      'Pagar',
      'Payer',
      'Bezahlen',
      'Annuler',
      'Cancelar',
    ];

    for (const label of riskyLabels) {
      const cand = makeEl({
        testId: 'action-btn',
        accessibleName: label,
        visibleText: label,
        normalizedLocator: `getByRole('button', { name: '${label}' })`,
      });
      const out = rankRepairCandidates({
        candidates: [cand],
        failedSelector: "locator('#save-btn')",
        fingerprint: fp,
      });
      if (out.best) {
        expect(out.best.requiresConfirmation, `label ${label} must require confirmation`).toBe(
          true,
        );
        expect(out.best.eligibleForAutoTrial, `label ${label} must not auto-trial`).toBe(false);
      }
    }
  });

  it('a removed element gives no candidate when only different ones remain', () => {
    const fp = makeFingerprint(
      makeEl({
        testId: 'save-invoice',
        role: 'button',
        accessibleName: 'Save invoice',
        container: 'New invoice',
      }),
    );

    const unrelated = [
      makeEl({
        testId: 'logout-link',
        role: 'link',
        accessibleName: 'Sign out',
        visibleText: 'Sign out',
        container: 'Header',
        tag: 'a',
        stableClasses: ['nav-link'],
        normalizedLocator: "getByRole('link', { name: 'Sign out' })",
      }),
      makeEl({
        testId: 'help-btn',
        role: 'button',
        accessibleName: 'Open help dialog',
        visibleText: 'Open help dialog',
        container: 'Footer',
        tag: 'button',
        stableClasses: ['ghost'],
        normalizedLocator: "getByRole('button', { name: 'Open help dialog' })",
      }),
    ];

    const out = rankRepairCandidates({
      candidates: unrelated,
      failedSelector: "locator('#save-btn')",
      fingerprint: fp,
    });
    expect(out.best).toBeNull();
    expect(out.candidates).toEqual([]);
  });

  it('reads the name of a role as the probe writes it', () => {
    // Before, only the role counted, and any button matched in full
    const nameOf = (selector: string) => parseSelectorHints(selector).accessibleName;
    expect(nameOf(`getByRole("button", {"name":"Open help"})`)).toBe('Open help');
    expect(nameOf(`getByRole("button", {"exact":true,"name":"Don't \\"save\\""})`)).toBe(
      `Don't "save"`,
    );
    expect(nameOf(`getByRole('button', { name: 'Open help' })`)).toBe('Open help');
    expect(nameOf(`getByRole("button")`)).toBeUndefined();
  });
});
