import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'Alice@Example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };
const meUser = { email: 'me@example.com', username: 'me', name: 'Me Myself', password: 'password-me' };
const PUBLIC_KEYS = ['avatarUrl', 'bio', 'createdAt', 'followersCount', 'followingCount', 'id', 'isFollowing', 'name', 'username'];
const USER_KEYS = ['avatarUrl', 'bio', 'createdAt', 'email', 'id', 'name', 'username'];

describe('users endpoints (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = (u: typeof alice) => http().post('/auth/register').send(u).expect(201);
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    const header = (res.headers['set-cookie'] as unknown as string[])[0];
    return header.split(';')[0];
  };
  const snapshot = () => t.prisma.user.findMany({ orderBy: { id: 'asc' } });

  let aliceCookie: string;
  let aliceId: number;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).body.id;
    await register(bob);
    aliceCookie = await cookieFor('alice_01', alice.password);
  });

  describe('GET /users/:username', () => {
    it.each(['Alice_01', 'alice_01', 'ALICE_01'])(
      '200 public profile for %s without cookie',
      async (name) => {
        const res = await http().get(`/users/${name}`);
        expect(res.status).toBe(200);
        expect(Object.keys(res.body as object).sort()).toEqual(PUBLIC_KEYS);
        expect(res.body).toMatchObject({ id: aliceId, username: 'Alice_01', name: 'Alice', bio: '' });
        expect(typeof res.body.createdAt).toBe('string');
        const text = res.text.toLowerCase();
        expect(text).not.toContain('email');
        expect(text).not.toContain('alice@example.com');
        expect(text).not.toContain('passwordhash');
        expect(text).not.toContain('usernamekey');
      },
    );

    it('followersCount and followingCount are 0 for a user without follows', async () => {
      const res = await http().get('/users/alice_01');
      expect(res.body.followersCount).toBe(0);
      expect(res.body.followingCount).toBe(0);
    });

    it('same body with a valid session cookie', async () => {
      const anon = await http().get('/users/alice_01');
      const authed = await http().get('/users/alice_01').set('Cookie', aliceCookie);
      expect(authed.status).toBe(200);
      expect(authed.body).toEqual(anon.body); // viewing own profile: isFollowing is false either way
    });

    it('works for another user while logged in as alice', async () => {
      const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ username: 'Bob_02', name: 'Bob' });
      expect(Object.keys(res.body as object).sort()).toEqual(PUBLIC_KEYS);
    });

    it('404 with a message body for an unknown username', async () => {
      const res = await http().get('/users/ghost');
      expect(res.status).toBe(404);
      expect(res.body.statusCode).toBe(404);
      expect(typeof res.body.message).toBe('string');
      expect(res.body.message.length).toBeGreaterThan(0);
    });

    it("'me' cannot be registered (username min length 3), so GET /users/me is always 404", async () => {
      const reg = await http().post('/auth/register').send(meUser);
      expect(reg.status).toBe(400);
      expect(await t.prisma.user.count({ where: { usernameKey: 'me' } })).toBe(0);
      const res = await http().get('/users/me');
      expect(res.status).toBe(404);
      expect(res.body.statusCode).toBe(404);
    });

    it('GET /users/me with a session is still 404 (not the session user)', async () => {
      const res = await http().get('/users/me').set('Cookie', aliceCookie);
      expect(res.status).toBe(404);
    });

    describe('isFollowing', () => {
      const flag = (res: request.Response) => res.body.isFollowing as unknown;
      const bobCookie = () => cookieFor('bob_02', bob.password);

      it('is false (strictly boolean) for an anonymous request', async () => {
        const res = await http().get('/users/bob_02');
        expect(res.status).toBe(200);
        expect(flag(res)).toBe(false);
        expect(Object.keys(res.body as object).sort()).toEqual(PUBLIC_KEYS);
      });

      it('is true for a viewer who follows the profile, false for the reverse direction', async () => {
        await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
        expect(res.status).toBe(200);
        expect(flag(res)).toBe(true);
        expect(Object.keys(res.body as object).sort()).toEqual(PUBLIC_KEYS);
        expect(flag(await http().get('/users/alice_01').set('Cookie', await bobCookie()))).toBe(false);
        expect(flag(await http().get('/users/bob_02'))).toBe(false);
        expect(flag(await http().get('/users/bob_02').set('Cookie', await bobCookie()))).toBe(false);
      });

      it('is false for a logged-in viewer who does not follow the profile', async () => {
        const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
        expect(res.status).toBe(200);
        expect(flag(res)).toBe(false);
      });

      it("is false on the viewer's own profile, even if a follow row to self existed", async () => {
        expect(flag(await http().get('/users/alice_01').set('Cookie', aliceCookie))).toBe(false);
        await t.prisma.follow.create({ data: { followerId: aliceId, followingId: aliceId } });
        expect(flag(await http().get('/users/alice_01').set('Cookie', aliceCookie))).toBe(false);
      });

      it('turns false again after unfollow', async () => {
        await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        expect(flag(await http().get('/users/bob_02').set('Cookie', aliceCookie))).toBe(true);
        await http().delete('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        expect(flag(await http().get('/users/bob_02').set('Cookie', aliceCookie))).toBe(false);
      });

      it.each(['sid=garbage', 'sid=', 'sid=%E0%A4%A', 'other=1', 'sid=' + 'x'.repeat(300)])(
        'cookie %.40s never yields 401: 200 with isFollowing false',
        async (cookie) => {
          await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
          const res = await http().get('/users/bob_02').set('Cookie', cookie);
          expect(res.status).toBe(200);
          expect(flag(res)).toBe(false);
          expect(Object.keys(res.body as object).sort()).toEqual(PUBLIC_KEYS);
        },
      );

      it('an expired session yields 200 with isFollowing false', async () => {
        await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        await t.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
        const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
        expect(res.status).toBe(200);
        expect(flag(res)).toBe(false);
      });

      it('after logout the old cookie gives 200 with isFollowing false', async () => {
        await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
        const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
        expect(res.status).toBe(200);
        expect(flag(res)).toBe(false);
      });

      it('unknown user stays 404 with or without cookie; counts are unchanged and email never leaks', async () => {
        expect((await http().get('/users/ghost').set('Cookie', aliceCookie)).status).toBe(404);
        expect((await http().get('/users/ghost').set('Cookie', 'sid=garbage')).status).toBe(404);
        await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
        const res = await http().get('/users/bob_02').set('Cookie', aliceCookie);
        expect(res.body).toMatchObject({ followersCount: 1, followingCount: 0 });
        expect(res.text.toLowerCase()).not.toContain('email');
        expect(res.text).not.toContain('@example.com');
      });
    });
  });

  describe('PATCH /users/me', () => {
    const patch = (body: unknown, cookie = aliceCookie) =>
      http().patch('/users/me').set('Cookie', cookie).send(body as object);

    it.each([
      ['name', { name: 'Alice Smith' }, { name: 'Alice Smith', bio: '' }],
      ['bio', { bio: 'Hello world' }, { name: 'Alice', bio: 'Hello world' }],
      ['both', { name: 'A', bio: 'b' }, { name: 'A', bio: 'b' }],
      ['name 1 char', { name: 'x' }, { name: 'x', bio: '' }],
      ['name 50 chars', { name: 'n'.repeat(50) }, { name: 'n'.repeat(50), bio: '' }],
      ['bio 160 chars', { bio: 'b'.repeat(160) }, { name: 'Alice', bio: 'b'.repeat(160) }],
    ])('200 updates %s: body, DB changed, other user untouched', async (_l, body, expected) => {
      const bobBefore = await t.prisma.user.findUniqueOrThrow({ where: { usernameKey: 'bob_02' } });
      const res = await patch(body);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object).sort()).toEqual(USER_KEYS);
      expect(res.body).toMatchObject({
        id: aliceId,
        email: 'alice@example.com',
        username: 'Alice_01',
        ...expected,
      });
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');

      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: aliceId } });
      expect(row).toMatchObject(expected);
      expect(row.email).toBe('alice@example.com');
      expect(row.usernameKey).toBe('alice_01');
      expect((await http().get('/auth/me').set('Cookie', aliceCookie)).body).toEqual(res.body);
      expect(await t.prisma.user.findUniqueOrThrow({ where: { usernameKey: 'bob_02' } })).toEqual(
        bobBefore,
      );
    });

    it('bio can be cleared with ""', async () => {
      await patch({ bio: 'something' }).expect(200);
      const res = await patch({ bio: '' });
      expect(res.status).toBe(200);
      expect(res.body.bio).toBe('');
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: aliceId } })).bio).toBe('');
    });

    it('public profile reflects the update', async () => {
      await patch({ name: 'Renamed', bio: 'New bio' }).expect(200);
      const res = await http().get('/users/alice_01');
      expect(res.body).toMatchObject({ name: 'Renamed', bio: 'New bio' });
    });

    it('empty body is a no-op returning the current user', async () => {
      const before = await snapshot();
      const res = await patch({});
      expect(res.status).toBe(200);
      expect((await http().get('/auth/me').set('Cookie', aliceCookie)).body).toEqual(res.body);
      expect(Object.keys(res.body as object).sort()).toEqual(USER_KEYS);
      expect(await snapshot()).toEqual(before);
    });

    it.each([
      ['name empty', { name: '' }],
      ['name 51 chars', { name: 'n'.repeat(51) }],
      ['bio 161 chars', { bio: 'b'.repeat(161) }],
      ['name number', { name: 5 }],
      ['name null', { name: null }],
      ['name array', { name: ['a'] }],
      ['bio number', { bio: 5 }],
      ['bio null', { bio: null }],
      ['bio object', { bio: { a: 1 } }],
      ['unknown field', { foo: 'bar' }],
      ['email', { email: 'new@example.com' }],
      ['username', { username: 'hacker' }],
      ['password', { password: 'password-new' }],
      ['role', { role: 'admin' }],
      ['valid name plus forbidden field', { name: 'Valid', role: 'admin' }],
    ])('400 on %s and DB unchanged', async (_l, body) => {
      const before = await snapshot();
      const res = await patch(body);
      expect(res.status).toBe(400);
      expect(res.body.statusCode).toBe(400);
      expect(await snapshot()).toEqual(before);
    });

    it('401 without cookie and DB unchanged', async () => {
      const before = await snapshot();
      const res = await http().patch('/users/me').send({ name: 'Hacked' });
      expect(res.status).toBe(401);
      expect(res.body.statusCode).toBe(401);
      expect(await snapshot()).toEqual(before);
    });

    it('401 with garbage cookie and DB unchanged', async () => {
      const before = await snapshot();
      expect((await patch({ name: 'X' }, 'sid=garbage')).status).toBe(401);
      expect(await snapshot()).toEqual(before);
    });

    it('401 after logout and DB unchanged', async () => {
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      const before = await snapshot();
      const res = await patch({ name: 'Late' });
      expect(res.status).toBe(401);
      expect(await snapshot()).toEqual(before);
    });

    it("only updates the session's own user when others exist", async () => {
      const bobCookie = await cookieFor('bob_02', bob.password);
      const res = await patch({ name: 'Bob Renamed' }, bobCookie);
      expect(res.status).toBe(200);
      expect(res.body.username).toBe('Bob_02');
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: aliceId } })).name).toBe('Alice');
      const bobRow = await t.prisma.user.findUniqueOrThrow({ where: { usernameKey: 'bob_02' } });
      expect(bobRow.name).toBe('Bob Renamed');
    });
  });
});
