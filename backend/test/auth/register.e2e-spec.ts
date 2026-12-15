import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const valid = {
  email: 'Alice@Example.com',
  username: 'Alice_01',
  name: 'Alice',
  password: 'correct-horse',
};

describe('POST /auth/register (e2e)', () => {
  let t: TestApp;
  const post = (body: unknown) =>
    request(t.app.getHttpServer())
      .post('/auth/register')
      .send(body as object);

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
  });

  it('GET / still works with app.setup applied', async () => {
    const res = await request(t.app.getHttpServer()).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toBe('Hello World!');
  });

  it('201 creates the user, hashes the password, lowercases email, no session/cookie', async () => {
    const res = await post(valid);
    expect(res.status).toBe(201);
    expect(res.headers['set-cookie']).toBeUndefined();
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
    expect(typeof res.body.id).toBe('number');
    expect(Number.isNaN(Date.parse(res.body.createdAt as string))).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const stored = await t.prisma.user.findUniqueOrThrow({
      where: { id: res.body.id as number },
    });
    expect(stored.email).toBe('alice@example.com');
    expect(stored.usernameKey).toBe('alice_01');
    expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(stored.passwordHash).not.toContain(valid.password);
    expect(await t.prisma.session.count()).toBe(0);
  });

  it.each(['alice@example.com', 'ALICE@EXAMPLE.COM'])(
    '409 duplicate email (%s)',
    async (email) => {
      await post(valid);
      const res = await post({ ...valid, email, username: 'other_user' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ message: 'Email already registered' });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await t.prisma.user.count()).toBe(1);
    },
  );

  it('409 duplicate username differing only by case', async () => {
    await post(valid);
    const res = await post({
      ...valid,
      email: 'other@example.com',
      username: 'ALICE_01',
    });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: 'Username already taken' });
    expect(await t.prisma.user.count()).toBe(1);
  });

  it('concurrent duplicate registrations yield one 201 and one 409, never 500', async () => {
    const [a, b] = await Promise.all([post(valid), post(valid)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([201, 409]);
    expect(await t.prisma.user.count()).toBe(1);
  });

  it.each([
    ['email', { email: 'not-an-email' }],
    ['email missing', { email: undefined }],
    ['username too short', { username: 'ab' }],
    ['username too long', { username: 'a'.repeat(21) }],
    ['username chars', { username: 'bad name!' }],
    ['name empty', { name: '' }],
    ['name too long', { name: 'n'.repeat(51) }],
    ['password too short', { password: 'short' }],
    ['password too long', { password: 'p'.repeat(129) }],
    ['password not a string', { password: 12345678 }],
  ])('400 invalid %s', async (_label, override) => {
    const res = await post({ ...valid, ...override });
    expect(res.status).toBe(400);
    expect(res.body.statusCode).toBe(400);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await t.prisma.user.count()).toBe(0);
  });

  it('400 on an unknown field (role)', async () => {
    const res = await post({ ...valid, role: 'admin' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('property role should not exist');
    expect(await t.prisma.user.count()).toBe(0);
    expect(await t.prisma.session.count()).toBe(0);
  });
});
