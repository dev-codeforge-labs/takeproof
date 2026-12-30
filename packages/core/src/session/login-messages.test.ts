import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { sanitizeLoginErrorReason, validateSessionUrl } from './login.js';

describe('login messages security', () => {
  it('state never reaches events, errors or verbose output', () => {
    // Reject non-http(s) URLs
    expect(() => validateSessionUrl('file:///etc/passwd')).toThrowError(TakeproofError);
    expect(() => validateSessionUrl('javascript:alert(1)')).toThrowError(TakeproofError);
    expect(validateSessionUrl('https://app.example.com/login').origin).toBe(
      'https://app.example.com',
    );

    // Multi-line errors are truncated to first safe line without dumping full stack/state
    const multi = `Browser channel "missing-browser" not found\n{"cookies":[{"value":"SUPER_SECRET_TOKEN"}]}`;
    const sanitized = sanitizeLoginErrorReason(multi);
    expect(sanitized).toBe('Browser channel "missing-browser" not found');
    expect(sanitized).not.toContain('SUPER_SECRET_TOKEN');
  });
});
