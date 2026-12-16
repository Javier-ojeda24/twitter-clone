import { describe, expect, it } from 'vitest';
import { parseTrustProxy } from './app.setup.js';

describe('parseTrustProxy', () => {
  it.each([undefined, '', '   '])('returns undefined for %j (proxy not trusted)', (value) => {
    expect(parseTrustProxy({ TRUST_PROXY: value })).toBeUndefined();
  });

  it.each([
    ['1', 1],
    [' 2 ', 2],
  ])('parses %j as %d hops', (value, hops) => {
    expect(parseTrustProxy({ TRUST_PROXY: value })).toBe(hops);
  });

  it.each(['0', '-1', 'true', '1.5', 'loopback', '1e3'])('rejects %j at startup', (value) => {
    expect(() => parseTrustProxy({ TRUST_PROXY: value })).toThrow('TRUST_PROXY must be a positive integer');
  });
});
