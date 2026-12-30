import { randomBytes, randomUUID } from 'node:crypto';

export interface Clock {
  now(): number;
  isoNow(): string;
}

export interface IdGenerator {
  uuid(): string;
  hex(bytes: number): string;
}

export function createSystemClock(): Clock {
  return {
    now: () => Date.now(),
    isoNow: () => new Date().toISOString(),
  };
}

export function createSystemIdGenerator(): IdGenerator {
  return {
    uuid: () => randomUUID(),
    hex: (bytes: number) => randomBytes(bytes).toString('hex'),
  };
}
