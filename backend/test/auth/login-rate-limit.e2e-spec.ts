import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../src/auth/auth.service.js';
import {
  LoginRateLimiter,
  MAX_FAILURES_PER_ADDRESS,
  addressKey,
} from '../../src/auth/login-rate-limiter.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = {
  email: 'alice@example.com',
  username: 'Alice_01',
  name: 'Alice',
  password: 'correct-horse',
};
const BLOCKED = { message: 'Too many login attempts' };
const INVALID = { message: 'Invalid credentials' };

describe('login rate limiting (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const express = () =>
    t.app.getHttpAdapter().getInstance() as { set: (name: string, value: unknown) => void };
  const login = (identifier: string, password: string, forwardedFor?: string) => {
    const req = http().post('/auth/login');
    if (forwardedFor) req.set('X-Forwarded-For', forwardedFor);
    return req.send({ identifier, password });
  };
  const wrong = (identifier = 'alice_01', forwardedFor?: string) =>
    login(identifier, 'wrong-password', forwardedFor);
  const right = (forwardedFor?: string) => login('alice_01', alice.password, forwardedFor);

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    t.app.get(LoginRateLimiter).clear();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    await http().post('/auth/register').send(alice).expect(201);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    express().set('trust proxy', false);
  });

  it('answers 401 for the first 5 wrong passwords and 429 from the 6th', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await wrong();
      expect(res.status).toBe(401);
      expect(res.body).toEqual(INVALID);
    }
    const blocked = await wrong();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual(BLOCKED);
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
  });

  it('blocks even the correct password while blocked: no cookie, no session created', async () => {
    for (let i = 0; i < 5; i++) await wrong();
    const res = await right();
    expect(res.status).toBe(429);
    expect(res.body).toEqual(BLOCKED);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await t.prisma.session.count()).toBe(0);
  });

  it('answers a blocked unknown user exactly like a blocked real user', async () => {
    for (let i = 0; i < 5; i++) await wrong('ghost');
    const ghost = await wrong('ghost');
    for (let i = 0; i < 5; i++) await wrong();
    const real = await wrong();
    expect(ghost.status).toBe(429);
    expect(ghost.body).toEqual(real.body);
    expect(ghost.headers['retry-after']).toBeDefined();
  });

  it('counts the same account under any casing or spacing of the identifier', async () => {
    for (const identifier of ['alice_01', 'ALICE_01', ' Alice_01 ', 'Alice_01', 'aLiCe_01']) {
      expect((await wrong(identifier)).status).toBe(401);
    }
    expect((await wrong('ALICE_01')).status).toBe(429);
    // The email is a different identifier string: it has its own counter.
    expect((await wrong('alice@example.com')).status).toBe(401);
  });

  it('does not block other identifiers from the same address', async () => {
    for (let i = 0; i < 5; i++) await wrong();
    expect((await wrong()).status).toBe(429);
    expect((await wrong('someone-else')).status).toBe(401);
  });

  it('a successful login resets the counter of that identifier', async () => {
    for (let i = 0; i < 4; i++) await wrong();
    expect((await right()).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(401);
    expect((await right()).status).toBe(200);
  });

  it('unknown-user failures and validation errors behave as before below the limit', async () => {
    expect((await wrong('nobody')).body).toEqual(INVALID);
    const invalid = await http().post('/auth/login').send({ identifier: 'alice_01' });
    expect(invalid.status).toBe(400);
  });

  it('ignores X-Forwarded-For unless a proxy is trusted: a forged header does not reset the counter', async () => {
    for (let i = 0; i < 5; i++) await wrong('alice_01', `10.0.0.${i}`);
    expect((await wrong('alice_01', '10.0.1.1')).status).toBe(429);
  });

  it('with a trusted proxy, each client address has its own counters', async () => {
    express().set('trust proxy', 1);
    for (let i = 0; i < 5; i++) await wrong('alice_01', '10.0.0.1');
    expect((await wrong('alice_01', '10.0.0.1')).status).toBe(429);
    expect((await wrong('alice_01', '10.0.0.2')).status).toBe(401);
    expect((await right('10.0.0.2')).status).toBe(200);
  });

  it('does not let a concurrent burst exceed 5 attempts per identifier', async () => {
    const spy = vi.spyOn(t.app.get(AuthService), 'login');
    const responses = await Promise.all(Array.from({ length: 20 }, () => wrong()));
    expect(spy.mock.calls.length).toBeLessThanOrEqual(5);
    expect(responses.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
    expect(responses.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(15);
  });

  it('a concurrent burst with the right password still logs in and leaves no stale attempts', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => right()));
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    // The address counter was not consumed by the successful logins.
    for (let i = 0; i < 5; i++) expect((await wrong('other-' + i)).status).toBe(401);
    expect((await wrong('another')).status).toBe(401);
  });

  it('a request that fails for a reason other than bad credentials does not count as an attempt', async () => {
    vi.spyOn(t.app.get(AuthService), 'login').mockRejectedValue(new Error('db down'));
    for (let i = 0; i < 6; i++) expect((await wrong()).status).toBe(500);
  });

  it('blocks an address that fails against many identifiers (password spraying)', async () => {
    express().set('trust proxy', 1);
    const limiter = t.app.get(LoginRateLimiter);
    for (let i = 0; i < MAX_FAILURES_PER_ADDRESS; i++) limiter.recordFailure(addressKey('10.0.0.9'));
    const blocked = await right('10.0.0.9');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual(BLOCKED);
    expect((await right('10.0.0.10')).status).toBe(200);
  });
});
