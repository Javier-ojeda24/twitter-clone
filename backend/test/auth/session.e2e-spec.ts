import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimiter } from '../../src/auth/login-rate-limiter.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = {
  email: 'Alice@Example.com',
  username: 'Alice_01',
  name: 'Alice',
  password: 'correct-horse',
};
const INVALID = { message: 'Invalid credentials' };
const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

function sidOf(res: request.Response): { raw: string; header: string } {
  const header = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
    c.startsWith('sid='),
  ) as string;
  return { raw: header.split(';')[0].slice('sid='.length), header };
}

describe('auth session endpoints (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const login = (body: unknown) => http().post('/auth/login').send(body as object);
  const loginAlice = () => login({ identifier: 'alice_01', password: alice.password });
  const originalEnv = process.env.NODE_ENV;
  const originalCookieSecure = process.env.COOKIE_SECURE;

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
    process.env.NODE_ENV = originalEnv;
    if (originalCookieSecure === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = originalCookieSecure;
  });

  describe('POST /auth/login', () => {
    it.each([
      ['email', 'alice@example.com'],
      ['email in other case', 'ALICE@Example.COM'],
      ['username', 'Alice_01'],
      ['username lowercase', 'alice_01'],
      ['username uppercase', 'ALICE_01'],
    ])('200 by %s: user body, cookie attributes and stored hash', async (_l, identifier) => {
      const before = Date.now();
      const res = await login({ identifier, password: alice.password });
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object).sort()).toEqual([
        'avatarUrl',
        'bio',
        'createdAt',
        'email',
        'id',
        'name',
        'username',
      ]);
      expect(res.body).toMatchObject({
        email: 'alice@example.com',
        username: 'Alice_01',
        name: 'Alice',
        bio: '',
        avatarUrl: null,
      });
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');

      const { raw, header } = sidOf(res);
      expect(raw.length).toBeGreaterThanOrEqual(43);
      expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(header).toContain('HttpOnly');
      expect(header).toContain('SameSite=Lax');
      expect(header).toContain('Path=/');
      expect(header).toContain('Max-Age=86400');
      expect(header).not.toContain('Secure');

      const sessions = await t.prisma.session.findMany();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].tokenHash).not.toBe(raw);
      expect(sessions[0].tokenHash).toBe(sha256(raw));
      expect(sessions[0].userId).toBe(res.body.id);
      const ttl = sessions[0].expiresAt.getTime() - before;
      expect(ttl).toBeGreaterThan(DAY_MS - 60_000);
      expect(ttl).toBeLessThan(DAY_MS + 60_000);
    });

    it('issues a different token on every login', async () => {
      const a = sidOf(await loginAlice());
      const b = sidOf(await loginAlice());
      expect(a.raw).not.toBe(b.raw);
      expect(await t.prisma.session.count()).toBe(2);
    });

    it('Secure flag only when NODE_ENV=production', async () => {
      process.env.NODE_ENV = 'production';
      const res = await loginAlice();
      expect(sidOf(res).header).toContain('Secure');
      expect(sidOf(res).header).toContain('HttpOnly');
    });

    it('COOKIE_SECURE=true adds Secure without NODE_ENV=production, and false removes it in production', async () => {
      process.env.COOKIE_SECURE = 'true';
      expect(sidOf(await loginAlice()).header).toContain('Secure');
      process.env.NODE_ENV = 'production';
      process.env.COOKIE_SECURE = 'false';
      expect(sidOf(await loginAlice()).header).not.toContain('Secure');
    });

    it('401 wrong password / unknown user: identical bodies, no cookie, no session', async () => {
      const wrong = await login({ identifier: 'alice_01', password: 'wrong-password' });
      const unknown = await login({ identifier: 'nobody', password: 'wrong-password' });
      const unknownEmail = await login({ identifier: 'no@body.com', password: alice.password });
      for (const res of [wrong, unknown, unknownEmail]) {
        expect(res.status).toBe(401);
        expect(res.body).toEqual(INVALID);
        expect(res.text).toBe(JSON.stringify(INVALID));
        expect(res.headers['set-cookie']).toBeUndefined();
      }
      expect(await t.prisma.session.count()).toBe(0);
    });

    it('401 (not 500) when the stored hash is malformed', async () => {
      await t.prisma.user.updateMany({ data: { passwordHash: 'garbage' } });
      const res = await loginAlice();
      expect(res.status).toBe(401);
      expect(res.body).toEqual(INVALID);
      expect(await t.prisma.session.count()).toBe(0);
    });

    it.each([
      ['identifier missing', { password: 'x' }],
      ['identifier empty', { identifier: '', password: 'x' }],
      ['identifier not a string', { identifier: 5, password: 'x' }],
      ['password missing', { identifier: 'alice_01' }],
      ['password empty', { identifier: 'alice_01', password: '' }],
      ['password not a string', { identifier: 'alice_01', password: 12345678 }],
      ['password too long', { identifier: 'alice_01', password: 'p'.repeat(129) }],
      ['unknown field', { identifier: 'alice_01', password: alice.password, role: 'admin' }],
    ])('400 on %s', async (_l, body) => {
      const res = await login(body);
      expect(res.status).toBe(400);
      expect(res.body.statusCode).toBe(400);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await t.prisma.session.count()).toBe(0);
    });
  });

  describe('GET /auth/me', () => {
    it('401 without cookie', async () => {
      const res = await http().get('/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.statusCode).toBe(401);
    });

    it('401 with a garbage cookie', async () => {
      const res = await http().get('/auth/me').set('Cookie', 'sid=garbage');
      expect(res.status).toBe(401);
    });

    it('401 with an empty cookie value', async () => {
      const res = await http().get('/auth/me').set('Cookie', 'sid=');
      expect(res.status).toBe(401);
    });

    it('401 for an expired session (and it is purged)', async () => {
      const cookie = sidOf(await loginAlice());
      await t.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      const res = await http().get('/auth/me').set('Cookie', `sid=${cookie.raw}`);
      expect(res.status).toBe(401);
      expect(await t.prisma.session.count()).toBe(0);
    });

    it('200 with the user body for a valid session', async () => {
      const l = await loginAlice();
      const res = await http().get('/auth/me').set('Cookie', `sid=${sidOf(l).raw}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(l.body);
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    });
  });

  describe('POST /auth/logout', () => {
    it('401 without a session and changes nothing', async () => {
      await loginAlice();
      const res = await http().post('/auth/logout');
      expect(res.status).toBe(401);
      expect(await t.prisma.session.count()).toBe(1);
    });

    it('204 deletes only that session, clears the cookie, old cookie then 401', async () => {
      const a = sidOf(await loginAlice());
      const b = sidOf(await loginAlice());
      const res = await http().post('/auth/logout').set('Cookie', `sid=${a.raw}`);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      const cleared = sidOf(res).header;
      expect(cleared.startsWith('sid=;')).toBe(true);
      expect(cleared).toContain('Expires=Thu, 01 Jan 1970');
      expect(cleared).toContain('HttpOnly');
      expect(cleared).toContain('SameSite=Lax');
      expect(cleared).toContain('Path=/');

      const rows = await t.prisma.session.findMany();
      expect(rows.map((r) => r.tokenHash)).toEqual([sha256(b.raw)]);
      expect((await http().get('/auth/me').set('Cookie', `sid=${a.raw}`)).status).toBe(401);
      expect((await http().get('/auth/me').set('Cookie', `sid=${b.raw}`)).status).toBe(200);
    });

    it('clear cookie carries Secure in production', async () => {
      const a = sidOf(await loginAlice());
      process.env.NODE_ENV = 'production';
      const res = await http().post('/auth/logout').set('Cookie', `sid=${a.raw}`);
      expect(sidOf(res).header).toContain('Secure');
    });
  });

  it('authentication flow: register -> login -> me -> logout -> me(401)', async () => {
    const user = {
      email: 'Bob@Example.com',
      username: 'Bob_99',
      name: 'Bob',
      password: 'battery-staple',
    };
    const reg = await http().post('/auth/register').send(user);
    expect(reg.status).toBe(201);
    expect(reg.headers['set-cookie']).toBeUndefined();

    const agent = request.agent(t.app.getHttpServer());
    const l = await agent
      .post('/auth/login')
      .send({ identifier: 'bob@example.com', password: user.password });
    expect(l.status).toBe(200);
    expect(l.body).toEqual(reg.body);

    const me = await agent.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body).toEqual(reg.body);

    expect((await agent.post('/auth/logout')).status).toBe(204);
    expect((await agent.get('/auth/me')).status).toBe(401);
    expect(await t.prisma.session.count({ where: { user: { usernameKey: 'bob_99' } } })).toBe(0);
  });
});
