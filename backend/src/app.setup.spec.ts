import { describe, expect, it, vi } from 'vitest';
import { configureTrustProxy, parseTrustProxy } from './app.setup.js';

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

describe('configureTrustProxy', () => {
  it('sets "trust proxy" to the hop count when TRUST_PROXY=1', () => {
    const app = { set: vi.fn() };
    configureTrustProxy(app, { TRUST_PROXY: '1' });
    expect(app.set).toHaveBeenCalledTimes(1);
    expect(app.set).toHaveBeenCalledWith('trust proxy', 1);
  });

  it.each([undefined, '', '  '])('does not call set for %j', (value) => {
    const app = { set: vi.fn() };
    configureTrustProxy(app, { TRUST_PROXY: value });
    expect(app.set).not.toHaveBeenCalled();
  });

  it('throws for an invalid value before calling set', () => {
    const app = { set: vi.fn() };
    expect(() => configureTrustProxy(app, { TRUST_PROXY: 'true' })).toThrow('TRUST_PROXY must be a positive integer');
    expect(app.set).not.toHaveBeenCalled();
  });
});
