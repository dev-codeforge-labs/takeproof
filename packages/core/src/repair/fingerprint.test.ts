import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ElementDescriptor } from '@takeproof/contracts';
import { resolveDataLocations } from '../paths.js';
import { FingerprintStore } from './fingerprints.js';

const sampleEl: ElementDescriptor = {
  role: 'button',
  accessibleName: 'Save invoice',
  label: '',
  placeholder: '',
  title: '',
  testId: 'save-invoice',
  id: 'save-btn',
  tag: 'button',
  stableClasses: ['btn'],
  visibleText: 'Save invoice',
  container: 'New invoice',
  positionAmongEquals: 0,
  normalizedLocator: "getByRole('button', { name: 'Save invoice' })",
};

describe('fingerprint store', () => {
  it('survives a line change and is replaced when the selector changes', () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-fp-unit-'));
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
      const store = new FingerprintStore('/tmp/my-project', locations);

      store.upsertMany(
        [
          {
            testId: 't1',
            file: 'pages/invoice.page.ts',
            line: 10,
            selectorText: 'locator("#save-btn")',
            action: 'click',
            order: 0,
            element: sampleEl,
          },
        ],
        '2026-12-27T10:00:00.000Z',
      );

      // Survives a line shift (line 10 -> line 25)
      const foundAfterShift = store.findForFailure({
        file: 'pages/invoice.page.ts',
        line: 25,
        selectorText: 'locator("#save-btn")',
        testId: 't1',
      });
      expect(foundAfterShift?.element.testId).toBe('save-invoice');

      // Replaced when selector changes at the same order
      store.upsertMany(
        [
          {
            testId: 't1',
            file: 'pages/invoice.page.ts',
            line: 25,
            selectorText: 'getByRole("button", {"name":"Store invoice"})',
            action: 'click',
            order: 0,
            element: { ...sampleEl, accessibleName: 'Store invoice' },
          },
        ],
        '2026-12-27T11:00:00.000Z',
      );

      const loaded = store.load();
      expect(Object.keys(loaded.entries).length).toBe(1);
      expect(Object.values(loaded.entries)[0]?.element.accessibleName).toBe('Store invoice');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
