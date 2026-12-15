import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIMIT,
  encodeCursor,
  MAX_LIMIT,
  parseCursor,
  parseLimit,
} from './pagination.js';

describe('parseLimit', () => {
  it('defaults to 20 when absent', () => {
    expect(DEFAULT_LIMIT).toBe(20);
    expect(parseLimit(undefined)).toBe(20);
  });

  it.each([
    ['1', 1],
    ['5', 5],
    ['50', 50],
  ])('accepts %s', (raw, expected) => {
    expect(MAX_LIMIT).toBe(50);
    expect(parseLimit(raw)).toBe(expected);
  });

  it.each(['5abc', '0', '-1', '1.5', '51', '', ' 5', '05', '1e1', '0x10', '+5', 'abc'])(
    'rejects %j with 400',
    (raw) => {
      expect(() => parseLimit(raw)).toThrow(BadRequestException);
    },
  );

  it.each([['1', '2'], { a: '1' }, 5, null, true])('rejects non-string %j', (raw) => {
    expect(() => parseLimit(raw)).toThrow(BadRequestException);
  });
});

describe('parseCursor', () => {
  it('is undefined when absent', () => {
    expect(parseCursor(undefined)).toBeUndefined();
  });

  it('round-trips an opaque cursor', () => {
    const createdAt = new Date('2026-12-16T12:00:00.123Z');
    const cursor = encodeCursor({ createdAt, id: 42 });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parseCursor(cursor)).toEqual({ createdAt, id: 42 });
  });

  it('rejects a non-canonical spelling of an otherwise valid cursor', () => {
    // 4 payload bytes leave 4 spare bits in the last base64url char, so another
    // last char can decode to the very same bytes.
    const canonical = encodeCursor({ createdAt: new Date(1), id: 10 });
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const variant = alphabet.split('')
      .map((ch) => canonical.slice(0, -1) + ch)
      .find(
        (candidate) =>
          candidate !== canonical &&
          Buffer.from(candidate, 'base64url').equals(Buffer.from(canonical, 'base64url')),
      );
    expect(variant).toBeDefined();
    expect(() => parseCursor(variant)).toThrow(BadRequestException);
    expect(parseCursor(canonical)).toEqual({ createdAt: new Date(1), id: 10 });
  });

  const b64 = (s: string) => Buffer.from(s).toString('base64url');
  it.each([
    '',
    'garbage',
    '!!!',
    b64('abc'),
    b64('1.2.3'),
    b64('-5.1'),
    b64('1.0'),
    b64('1.-1'),
    b64('01.2'),
    b64('1.02'),
    b64('1.2147483648'),
    b64('99999999999999999.1'),
    `${b64('1700000000000.5')}=`,
    `${b64('1700000000000.5')}!`,
  ])('rejects %j with 400', (raw) => {
    expect(() => parseCursor(raw)).toThrow(BadRequestException);
  });

  it.each([['a', 'b'], { a: 1 }, 5, null])('rejects non-string %j', (raw) => {
    expect(() => parseCursor(raw)).toThrow(BadRequestException);
  });
});
