import { describe, expect, it } from 'vitest';
import {
  LOGIN_WINDOW_MS,
  LoginRateLimiter,
  addressKey,
  identifierKey,
} from './login-rate-limiter.js';

const T0 = 1_000_000;
const SECOND = 1000;

function failTimes(limiter: LoginRateLimiter, key: string, times: number, at = T0): void {
  for (let i = 0; i < times; i++) limiter.recordFailure(key, at);
}

describe('LoginRateLimiter', () => {
  it('allows a key with no failures', () => {
    expect(new LoginRateLimiter().retryAfterSeconds('k', 5, T0)).toBe(0);
  });

  it('allows up to max - 1 failures and blocks at max', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'k', 4);
    expect(limiter.retryAfterSeconds('k', 5, T0)).toBe(0);
    failTimes(limiter, 'k', 1);
    expect(limiter.retryAfterSeconds('k', 5, T0)).toBe(LOGIN_WINDOW_MS / SECOND);
  });

  it('reports the seconds until the oldest relevant failure leaves the window', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'k', 5);
    expect(limiter.retryAfterSeconds('k', 5, T0 + 10 * SECOND)).toBe(LOGIN_WINDOW_MS / SECOND - 10);
    expect(limiter.retryAfterSeconds('k', 5, T0 + LOGIN_WINDOW_MS - 500)).toBe(1);
  });

  it('unblocks once the window has passed', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'k', 5);
    expect(limiter.retryAfterSeconds('k', 5, T0 + LOGIN_WINDOW_MS)).toBe(0);
  });

  it('is a sliding window: only failures inside it count', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'k', 4, T0);
    limiter.recordFailure('k', T0 + LOGIN_WINDOW_MS + 1);
    expect(limiter.retryAfterSeconds('k', 5, T0 + LOGIN_WINDOW_MS + 1)).toBe(0);
  });

  it('tracks keys independently', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'a', 5);
    expect(limiter.retryAfterSeconds('a', 5, T0)).toBeGreaterThan(0);
    expect(limiter.retryAfterSeconds('b', 5, T0)).toBe(0);
  });

  it('reset clears one key only', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'a', 5);
    failTimes(limiter, 'b', 5);
    limiter.reset('a');
    expect(limiter.retryAfterSeconds('a', 5, T0)).toBe(0);
    expect(limiter.retryAfterSeconds('b', 5, T0)).toBeGreaterThan(0);
  });

  it('clear forgets every key', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'a', 5);
    limiter.clear();
    expect(limiter.retryAfterSeconds('a', 5, T0)).toBe(0);
  });

  it('bounds the number of tracked keys', () => {
    const limiter = new LoginRateLimiter();
    for (let i = 0; i < 10_050; i++) limiter.recordFailure(`k${i}`, T0);
    // The oldest keys were evicted (their failures are forgotten), the newest are kept.
    failTimes(limiter, 'k0', 4);
    expect(limiter.retryAfterSeconds('k0', 5, T0)).toBe(0);
    failTimes(limiter, 'k10049', 4);
    expect(limiter.retryAfterSeconds('k10049', 5, T0)).toBeGreaterThan(0);
  });
});

describe('login rate limit keys', () => {
  it('normalizes the identifier like the login does (trim, lower case)', () => {
    expect(identifierKey('1.2.3.4', '  Alice_01 ')).toBe(identifierKey('1.2.3.4', 'alice_01'));
  });

  it('separates addresses and identifiers, and never mixes the two key kinds', () => {
    expect(identifierKey('1.2.3.4', 'a')).not.toBe(identifierKey('1.2.3.5', 'a'));
    expect(identifierKey('1.2.3.4', 'a')).not.toBe(identifierKey('1.2.3.4', 'b'));
    expect(addressKey('1.2.3.4')).not.toBe(identifierKey('1.2.3.4', ''));
  });
});

describe('LoginRateLimiter.forgive', () => {
  it('takes back one attempt, so the key is under its limit again', () => {
    const limiter = new LoginRateLimiter();
    failTimes(limiter, 'k', 5);
    expect(limiter.retryAfterSeconds('k', 5, T0)).toBeGreaterThan(0);
    limiter.forgive('k', T0);
    expect(limiter.retryAfterSeconds('k', 5, T0)).toBe(0);
  });

  it('is harmless on an unknown key and on an emptied key', () => {
    const limiter = new LoginRateLimiter();
    limiter.forgive('missing', T0);
    failTimes(limiter, 'k', 1);
    limiter.forgive('k', T0);
    limiter.forgive('k', T0);
    expect(limiter.retryAfterSeconds('k', 1, T0)).toBe(0);
  });
});
