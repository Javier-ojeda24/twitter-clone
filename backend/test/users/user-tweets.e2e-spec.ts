import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../src/follows/pagination.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'alice@example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };
const carol = { email: 'carol@example.com', username: 'Carol_03', name: 'Carol', password: 'carol-password' };
const ITEM_KEYS = ['author', 'content', 'createdAt', 'id', 'imageUrl', 'likedByMe', 'likesCount'];
const AUTHOR_KEYS = ['avatarUrl', 'id', 'name', 'username'];
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const at = (n: number) => new Date(T0 + n * 60_000);
type Item = {
  id: number;
  content: string;
  likedByMe: boolean;
  likesCount: number;
  imageUrl: string | null;
  author: { id: number };
};

describe('GET /users/:username/tweets (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const list = (username: string, query = '', cookie = aliceCookie) => {
    const req = http().get(`/users/${username}/tweets${query}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const tweet = (authorId: number, content: string, createdAt: Date, imageFile: string | null = null) =>
    t.prisma.tweet.create({ data: { authorId, content, createdAt, imageFile } });
  const ids = (res: request.Response) => (res.body.items as Item[]).map((i) => i.id);
  const contents = (res: request.Response) => (res.body.items as Item[]).map((i) => i.content);

  let aliceId: number;
  let bobId: number;
  let carolId: number;
  let aliceCookie: string;
  let bobCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.tweet.deleteMany();
    await t.prisma.follow.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).id;
    bobId = (await register(bob)).id;
    carolId = (await register(carol)).id;
    aliceCookie = await cookieFor('alice_01', alice.password);
    bobCookie = await cookieFor('bob_02', bob.password);
  });

  it('returns only tweets authored by that user, exact keys, image fields, no email/passwordHash', async () => {
    await t.prisma.follow.create({ data: { followerId: bobId, followingId: carolId } });
    await tweet(bobId, 'bob one', at(1), `${'a'.repeat(32)}.png`);
    await tweet(carolId, 'carol one', at(2));
    await tweet(aliceId, 'alice one', at(3));
    const res = await list('bob_02');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toEqual(['items', 'nextCursor']);
    expect(contents(res)).toEqual(['bob one']);
    const item = (res.body.items as Item[])[0];
    expect(Object.keys(item).sort()).toEqual(ITEM_KEYS);
    expect(Object.keys(item.author).sort()).toEqual(AUTHOR_KEYS);
    expect(item.author.id).toBe(bobId);
    expect(item.imageUrl).toBe(`/media/${'a'.repeat(32)}.png`);
    expect(item.likesCount).toBe(0);
    expect(res.text).not.toMatch(/email|passwordHash|@example\.com/);
  });

  it('a stranger (unfollowed) profile is readable by any logged-in user', async () => {
    await tweet(carolId, 'hi', at(1));
    const res = await list('carol_03');
    expect(res.status).toBe(200);
    expect(contents(res)).toEqual(['hi']);
  });

  it('own profile works and an empty profile -> {items:[],nextCursor:null}', async () => {
    await tweet(aliceId, 'mine', at(1));
    expect(contents(await list('alice_01'))).toEqual(['mine']);
    expect((await list('carol_03')).body).toEqual({ items: [], nextCursor: null });
  });

  it('username lookup is case-insensitive', async () => {
    await tweet(bobId, 'x', at(1));
    expect(contents(await list('BOB_02'))).toEqual(['x']);
    expect(contents(await list('bOb_02'))).toEqual(['x']);
  });

  it('newest first, ties broken by id descending', async () => {
    const a = await tweet(bobId, 'old', at(1));
    const b = await tweet(bobId, 'tie 1', at(2));
    const c = await tweet(bobId, 'tie 2', at(2));
    const d = await tweet(bobId, 'new', at(3));
    expect(ids(await list('bob_02'))).toEqual([d.id, c.id, b.id, a.id]);
  });

  it('likedByMe and likesCount are relative to the viewer', async () => {
    const tw = await tweet(bobId, 'liked', at(1));
    await tweet(bobId, 'plain', at(0));
    await t.prisma.like.create({ data: { userId: aliceId, tweetId: tw.id } });
    await t.prisma.like.create({ data: { userId: carolId, tweetId: tw.id } });
    const asAlice = (await list('bob_02')).body.items as Item[];
    expect(asAlice.map((i) => [i.content, i.likesCount, i.likedByMe])).toEqual([
      ['liked', 2, true],
      ['plain', 0, false],
    ]);
    const asBob = (await list('bob_02', '', bobCookie)).body.items as Item[];
    expect(asBob.map((i) => [i.content, i.likesCount, i.likedByMe])).toEqual([
      ['liked', 2, false],
      ['plain', 0, false],
    ]);
  });

  it('walks pages with no duplicates or gaps, including tweets with the same createdAt', async () => {
    const created: { id: number; minute: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const minute = Math.floor(i / 3);
      created.push({ id: (await tweet(bobId, `t${i}`, at(minute))).id, minute });
    }
    await tweet(carolId, 'noise', at(1));
    const expected = [...created].sort((x, y) => y.minute - x.minute || y.id - x.id).map((c) => c.id);
    const walked: number[] = [];
    let cursor = '';
    for (let i = 0; i < 10; i++) {
      const res = await list('bob_02', `?limit=2${cursor}`);
      expect(res.status).toBe(200);
      walked.push(...ids(res));
      if (!res.body.nextCursor) break;
      cursor = `&cursor=${encodeURIComponent(res.body.nextCursor as string)}`;
    }
    expect(walked).toEqual(expected);
  });

  it('default limit is 20, limit 50 is allowed, a page that exactly fills has nextCursor null', async () => {
    for (let i = 0; i < 25; i++) await tweet(bobId, `t${i}`, at(i));
    const first = await list('bob_02');
    expect(first.body.items).toHaveLength(20);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    expect((await list('bob_02', '?limit=25')).body.nextCursor).toBeNull();
    expect((await list('bob_02', '?limit=50')).body.items).toHaveLength(25);
  });

  it('a deleted tweet disappears', async () => {
    const tw = await tweet(bobId, 'gone', at(1));
    await tweet(bobId, 'stay', at(2));
    await http().delete(`/tweets/${tw.id}`).set('Cookie', bobCookie).expect(204);
    expect(contents(await list('bob_02'))).toEqual(['stay']);
  });

  describe('validation', () => {
    it.each(['0', '-1', '1.5', '51', '5abc', '', '05', 'abc'])('limit=%j -> 400 with the timeline message', async (raw) => {
      const res = await list('bob_02', `?limit=${encodeURIComponent(raw)}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('limit must be an integer between 1 and 50');
    });

    it('repeated limit or cursor -> 400', async () => {
      expect((await list('bob_02', '?limit=1&limit=2')).status).toBe(400);
      expect((await list('bob_02', '?cursor=a&cursor=b')).status).toBe(400);
    });

    it.each(['', '!!!', 'abc', 'MQ'])('invalid cursor %j -> 400 "Invalid cursor"', async (raw) => {
      const res = await list('bob_02', `?cursor=${encodeURIComponent(raw)}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid cursor');
    });

    it('a valid cursor works', async () => {
      await tweet(bobId, 'a', at(1));
      await tweet(bobId, 'b', at(2));
      const far = encodeURIComponent(encodeCursor({ createdAt: new Date(Date.UTC(9000, 0, 1)), id: 2 ** 31 - 1 }));
      expect(contents(await list('bob_02', `?cursor=${far}`))).toEqual(['b', 'a']);
    });
  });

  describe('404 and authentication', () => {
    it('unknown username -> 404 "User not found"', async () => {
      const res = await list('nobody');
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('User not found');
    });

    it('401 without a cookie or with a garbage cookie; 401 beats 404 and a bad limit', async () => {
      const res = await list('bob_02', '', '');
      expect(res.status).toBe(401);
      expect(res.body).not.toHaveProperty('items');
      expect((await list('bob_02', '', 'sid=garbage')).status).toBe(401);
      expect((await list('nobody', '?limit=0', '')).status).toBe(401);
    });

    it('401 after logout', async () => {
      await tweet(bobId, 'secret-tweet', at(1));
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      const res = await list('bob_02');
      expect(res.status).toBe(401);
      expect(res.text).not.toContain('secret-tweet');
    });
  });

  describe('existing /users routes are not shadowed', () => {
    it('GET /users/:username, PATCH /users/me, DELETE /users/me/avatar and follow routes still work', async () => {
      expect((await http().get('/users/bob_02')).status).toBe(200);
      const patch = await http().patch('/users/me').set('Cookie', aliceCookie).send({ bio: 'hello' });
      expect(patch.status).toBe(200);
      expect(patch.body.username).toBe('Alice_01');
      expect((await http().delete('/users/me/avatar').set('Cookie', aliceCookie)).status).toBe(200);
      await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
      expect((await http().get('/users/bob_02/followers')).status).toBe(200);
    });

    it('"me" is not a valid username, so /users/me/tweets is a plain 404 "User not found"', async () => {
      const res = await list('me');
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('User not found');
    });
  });
});
