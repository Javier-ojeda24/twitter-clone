import { describe, expect, it } from 'vitest';
import { isCookieSecure } from './cookie-secure.js';

describe('isCookieSecure', () => {
  it.each([
    [{}, false],
    [{ NODE_ENV: 'development' }, false],
    [{ NODE_ENV: 'production' }, true],
    [{ COOKIE_SECURE: 'true' }, true],
    [{ COOKIE_SECURE: ' TRUE ' }, true],
    [{ COOKIE_SECURE: 'false', NODE_ENV: 'production' }, false],
    [{ COOKIE_SECURE: 'true', NODE_ENV: 'development' }, true],
    [{ COOKIE_SECURE: '', NODE_ENV: 'production' }, true],
    [{ COOKIE_SECURE: 'yes', NODE_ENV: 'production' }, true],
    [{ COOKIE_SECURE: 'yes' }, false],
  ])('%j -> %s', (env, expected) => {
    expect(isCookieSecure(env)).toBe(expected);
  });
});
