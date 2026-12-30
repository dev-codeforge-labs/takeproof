import { randomBytes, timingSafeEqual } from 'node:crypto';
import { TakeproofError } from '@takeproof/contracts';

export const AUTH_COOKIE_NAME = 'tp_auth';

export interface ServerAuthState {
  readonly initialToken: string;
  readonly cookieSecret: string;
  readonly allowedHosts: ReadonlySet<string>;
  readonly allowedOrigins: ReadonlySet<string>;
  consumeInitialToken(candidate: string): boolean;
  isCookieValid(cookieValue: string | undefined): boolean;
  isHostAllowed(hostHeader: string | undefined): boolean;
  isOriginAllowed(originHeader: string | undefined): boolean;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function createServerAuthState(port: number): ServerAuthState {
  const initialToken = randomBytes(32).toString('hex');
  const cookieSecret = randomBytes(32).toString('hex');
  let tokenConsumed = false;

  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);

  return {
    initialToken,
    cookieSecret,
    allowedHosts,
    allowedOrigins,

    consumeInitialToken(candidate: string): boolean {
      if (tokenConsumed || typeof candidate !== 'string' || candidate.length === 0) {
        return false;
      }
      if (!safeEqual(candidate, initialToken)) {
        return false;
      }
      tokenConsumed = true;
      return true;
    },

    isCookieValid(cookieValue: string | undefined): boolean {
      if (!cookieValue) return false;
      return safeEqual(cookieValue, cookieSecret);
    },

    isHostAllowed(hostHeader: string | undefined): boolean {
      if (!hostHeader) return false;
      return allowedHosts.has(hostHeader.toLowerCase());
    },

    isOriginAllowed(originHeader: string | undefined): boolean {
      if (!originHeader) return false;
      return allowedOrigins.has(originHeader.toLowerCase());
    },
  };
}

export function assertValidPort(port: number): void {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TakeproofError('SERVER_INVALID_PORT', { port: String(port) });
  }
}
