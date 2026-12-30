import { describe, expect, it } from 'vitest';
import { TEST_OUTCOMES, isPublishableOutcome, type TestOutcome } from './index.js';

describe('test outcomes', () => {
  it('only passed and passed-on-retry are publishable', () => {
    const expected: Record<TestOutcome, boolean> = {
      passed: true,
      'passed-on-retry': true,
      failed: false,
      'expected-failure': false,
      skipped: false,
    };

    for (const outcome of TEST_OUTCOMES) {
      expect(isPublishableOutcome(outcome)).toBe(expected[outcome]);
    }
  });
});
