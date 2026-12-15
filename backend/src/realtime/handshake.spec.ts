import { afterEach, describe, expect, it } from 'vitest';
import { isOriginAllowed, parseSessionCookie } from './handshake.js';

describe('parseSessionCookie', () => {
  it('reads sid among other cookies', () => {
    expect(parseSessionCookie('a=1; sid=abc_-123; b=2')).toBe('abc_-123');
  });
  it('decodes percent-encoding and tolerates quotes', () => {
    expect(parseSessionCookie('sid="a%20b"')).toBe('a b');
  });
  it('returns null when missing, empty, or malformed', () => {
    expect(parseSessionCookie(undefined)).toBeNull();
    expect(parseSessionCookie('x=1')).toBeNull();
    expect(parseSessionCookie('sid=')).toBeNull();
    expect(parseSessionCookie('sid=%E0%A4%A')).toBeNull();
  });
  it('does not match cookies that merely end with sid', () => {
    expect(parseSessionCookie('xsid=1')).toBeNull();
  });
});

describe('isOriginAllowed', () => {
  const OLD = process.env.WS_ALLOWED_ORIGINS;
  afterEach(() => {
    if (OLD === undefined) delete process.env.WS_ALLOWED_ORIGINS;
    else process.env.WS_ALLOWED_ORIGINS = OLD;
  });

  it('allows a missing Origin', () => {
    expect(isOriginAllowed(undefined, { host: 'a:1' })).toBe(true);
  });
  it('unset: matches Host or X-Forwarded-Host (first value, case-insensitive, with port)', () => {
    delete process.env.WS_ALLOWED_ORIGINS;
    expect(isOriginAllowed('http://Example.com:8080', { host: 'example.com:8080' })).toBe(true);
    expect(
      isOriginAllowed('http://example.com:8080', { host: 'backend:3000', 'x-forwarded-host': 'EXAMPLE.com:8080, other' }),
    ).toBe(true);
    expect(
      isOriginAllowed('http://example.com:8080', { host: 'backend:3000', 'x-forwarded-host': 'other, example.com:8080' }),
    ).toBe(false);
    expect(isOriginAllowed('http://example.com', { host: 'example.com:8080' })).toBe(false);
    expect(isOriginAllowed('http://evil.test', { host: 'example.com' })).toBe(false);
  });
  it('rejects an unparsable Origin', () => {
    expect(isOriginAllowed('null', { host: 'null' })).toBe(false);
    expect(isOriginAllowed('not a url', { host: 'x' })).toBe(false);
  });
  it('set: only the listed origins pass, regardless of Host', () => {
    process.env.WS_ALLOWED_ORIGINS = 'https://a.example, http://localhost:5173/';
    expect(isOriginAllowed('https://A.example', { host: 'zzz' })).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', { host: 'zzz' })).toBe(true);
    expect(isOriginAllowed('https://zzz', { host: 'zzz' })).toBe(false);
  });
});
