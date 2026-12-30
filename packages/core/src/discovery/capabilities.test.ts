import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { assertSupportedPlaywright, getPlaywrightCapabilities } from './capabilities.js';

describe('Playwright capabilities', () => {
  it('1.49 is rejected, 1.50 has the basic set and 1.66.1 has everything', () => {
    expect(() => assertSupportedPlaywright('1.49.1')).toThrowError(TakeproofError);
    try {
      assertSupportedPlaywright('1.49.0');
    } catch (err) {
      expect((err as TakeproofError).code).toBe('PLAYWRIGHT_UNSUPPORTED_VERSION');
    }

    const caps150 = assertSupportedPlaywright('1.50.0');
    expect(caps150.supported).toBe(true);
    expect(caps150.supportsVideoFps).toBe(false);
    expect(caps150.supportsLocatorNormalize).toBe(false);

    const caps166 = assertSupportedPlaywright('1.66.1');
    expect(caps166.supported).toBe(true);
    expect(caps166.supportsVideoFps).toBe(true);
    expect(caps166.supportsLocatorNormalize).toBe(true);
    expect(caps166.supportsIndexedDbStorageState).toBe(true);

    expect(getPlaywrightCapabilities('1.49.9').supported).toBe(false);
  });
});
