import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../src/follows/pagination.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'alice@example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };
const carol = { email: 'carol@example.com', username: 'Carol_03', name: 'Carol', password: 'carol-password' };
const PAGE_KEYS = ['items', 'nextCursor'];
const ITEM_KEYS = ['author', 'content', 'createdAt', 'id', 'imageUrl', 'likedByMe', 'likesCount'];
const AUTHOR_KEYS = ['avatarUrl', 'id', 'name', 'username'];
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const at = (n: number) => new Date(T0 + n * 60_000);
type Item = {
  id: number;
  content: string;
  createdAt: string;
  likesCount: number;
  likedByMe: boolean;
  author: { id: number; username: string; name: string; avatarUrl: string | null };
};

describe('GET /timeline (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const timeline = (query = '', cookie = aliceCookie) => {
    const req = http().get(`/timeline${query}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const tweet = (authorId: number, content: string, createdAt: Date) =>
    t.prisma.tweet.create({ data: { authorId, content, createdAt } });
  const link = (followerId: number, followingId: number) =>
    t.prisma.follow.create({ data: { followerId, followingId } });
  const ids = (res: request.Response) => (res.body.items as Item[]).map((i) => i.id);
  const contents = (res: request.Response) => (res.body.items as Item[]).map((i) => i.content);
  const next = (res: request.Response) => encodeURIComponent(res.body.nextCursor as string);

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

  it('empty timeline -> 200 {items:[],nextCursor:null}', async () => {
    const res = await timeline();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('shows own and followed tweets, never non-followed ones; exact keys, no email/passwordHash', async () => {
    await link(aliceId, bobId);
    await tweet(aliceId, 'mine', at(1));
    await tweet(bobId, 'bobs', at(2));
    await tweet(carolId, 'carols', at(3));
    const res = await timeline();
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toEqual(PAGE_KEYS);
    expect(contents(res)).toEqual(['bobs', 'mine']);
    expect(res.body.nextCursor).toBeNull();
    for (const item of res.body.items as Item[]) {
      expect(Object.keys(item).sort()).toEqual(ITEM_KEYS);
      expect(Object.keys(item.author).sort()).toEqual(AUTHOR_KEYS);
      expect(typeof item.createdAt).toBe('string');
      expect(item.likesCount).toBe(0);
      expect(item.likedByMe).toBe(false);
    }
    expect((res.body.items as Item[])[0]).toMatchObject({
      author: { id: bobId, username: 'Bob_02', name: 'Bob', avatarUrl: null },
    });
    const text = res.text.toLowerCase();
    expect(text).not.toContain('email');
    expect(text).not.toContain('@example.com');
    expect(text).not.toContain('passwordhash');
    expect(text).not.toContain('usernamekey');
  });

  it('only own tweets when following nobody; follow is one-directional', async () => {
    await link(bobId, aliceId);
    await tweet(aliceId, 'mine', at(1));
    await tweet(bobId, 'bobs', at(2));
    expect(contents(await timeline())).toEqual(['mine']);
    expect(contents(await timeline('', bobCookie))).toEqual(['bobs', 'mine']);
  });

  it('two users get different timelines', async () => {
    await link(aliceId, carolId);
    await tweet(aliceId, 'a', at(1));
    await tweet(bobId, 'b', at(2));
    await tweet(carolId, 'c', at(3));
    expect(contents(await timeline())).toEqual(['c', 'a']);
    expect(contents(await timeline('', bobCookie))).toEqual(['b']);
  });

  it('newest first by createdAt, ties broken by id descending', async () => {
    await link(aliceId, bobId);
    const a = await tweet(aliceId, 'old', at(1));
    const b = await tweet(bobId, 'tie1', at(5));
    const c = await tweet(aliceId, 'tie2', at(5));
    const d = await tweet(bobId, 'new', at(9));
    expect(ids(await timeline())).toEqual([d.id, c.id, b.id, a.id]);
  });

  it('walks 3+ pages with no duplicates or omissions, nextCursor null only at the end', async () => {
    await link(aliceId, bobId);
    for (let i = 0; i < 7; i++) {
      // ties on createdAt exercise the id tiebreak across page borders
      await tweet(i % 2 ? aliceId : bobId, `t${i}`, at(Math.floor(i / 3)));
    }
    await tweet(carolId, 'hidden', at(0));
    const all = (
      await t.prisma.tweet.findMany({
        where: { authorId: { in: [aliceId, bobId] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
    ).map((r) => r.id);
    expect(all).toHaveLength(7);

    const seen: number[] = [];
    let query = '?limit=3';
    let pages = 0;
    for (;;) {
      const res = await timeline(query);
      expect(res.status).toBe(200);
      pages++;
      seen.push(...ids(res));
      if (res.body.nextCursor === null) {
        break;
      }
      expect(res.body.items).toHaveLength(3);
      query = `?limit=3&cursor=${next(res)}`;
    }
    expect(pages).toBe(3);
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(7);
  });

  it('a page that exactly fills the limit with nothing after has nextCursor null', async () => {
    for (let i = 0; i < 3; i++) {
      await tweet(aliceId, `t${i}`, at(i));
    }
    const res = await timeline('?limit=3');
    expect(res.body.items).toHaveLength(3);
    expect(res.body.nextCursor).toBeNull();
  });

  it('tweets created between pages neither duplicate nor omit older ones', async () => {
    for (let i = 1; i <= 5; i++) {
      await tweet(aliceId, `t${i}`, at(i));
    }
    const first = await timeline('?limit=2');
    expect(contents(first)).toEqual(['t5', 't4']);
    await tweet(aliceId, 'fresh1', at(10));
    await tweet(aliceId, 'fresh2', at(6));
    const second = await timeline(`?limit=2&cursor=${next(first)}`);
    expect(contents(second)).toEqual(['t3', 't2']);
    const third = await timeline(`?limit=2&cursor=${next(second)}`);
    expect(contents(third)).toEqual(['t1']);
    expect(third.body.nextCursor).toBeNull();
  });

  it('unfollow removes that user tweets on the next request, refollow brings them back', async () => {
    await link(aliceId, bobId);
    await tweet(bobId, 'bobs', at(1));
    await tweet(aliceId, 'mine', at(2));
    expect(contents(await timeline())).toEqual(['mine', 'bobs']);
    await http().delete('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
    expect(contents(await timeline())).toEqual(['mine']);
    await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
    expect(contents(await timeline())).toEqual(['mine', 'bobs']);
  });

  it('deleting a tweet removes it; deleting a user cascades their tweets away', async () => {
    await link(aliceId, bobId);
    const mine = await tweet(aliceId, 'mine', at(1));
    await tweet(bobId, 'bobs', at(2));
    await http().delete(`/tweets/${mine.id}`).set('Cookie', aliceCookie).expect(204);
    expect(contents(await timeline())).toEqual(['bobs']);
    await t.prisma.user.delete({ where: { id: bobId } });
    const res = await timeline();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('a tweet created through the API appears with the API item shape', async () => {
    const created = await http().post('/tweets').set('Cookie', aliceCookie).send({ content: 'hello' }).expect(201);
    const res = await timeline();
    expect(res.body.items).toEqual([created.body]);
  });

  describe('limit', () => {
    beforeEach(async () => {
      for (let i = 0; i < 55; i++) {
        await tweet(aliceId, `t${i}`, at(i));
      }
    });

    it.each([1, 20, 50])('limit=%i -> that many items and a cursor', async (limit) => {
      const res = await timeline(`?limit=${limit}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(limit);
      expect(res.body.nextCursor).toEqual(expect.any(String));
    });

    it('defaults to 20', async () => {
      expect((await timeline()).body.items).toHaveLength(20);
    });

    it.each(['0', '-1', '1.5', '51', '5abc', '', '05', '1e1', '+5', ' 5', 'abc'])('limit=%j -> 400', async (raw) => {
      const res = await timeline(`?limit=${encodeURIComponent(raw)}`);
      expect(res.status).toBe(400);
      expect(res.body.statusCode).toBe(400);
    });

    it('repeated limit -> 400', async () => {
      expect((await timeline('?limit=1&limit=2')).status).toBe(400);
    });
  });

  describe('cursor', () => {
    beforeEach(async () => {
      await tweet(aliceId, 'a', at(1));
      await tweet(aliceId, 'b', at(2));
    });

    it.each(['', '!!!', 'abc', '%00', 'MQ', 'x'.repeat(5000)])('invalid cursor %j -> 400', async (raw) => {
      const res = await timeline(`?cursor=${encodeURIComponent(raw)}`);
      expect(res.status).toBe(400);
      expect(res.body.statusCode).toBe(400);
    });

    it('repeated cursor -> 400', async () => {
      expect((await timeline('?cursor=a&cursor=b')).status).toBe(400);
    });

    it.each([
      [0, 1],
      [8.64e15, 2 ** 31 - 1],
      [8.64e15 + 1, 1],
      [4e20, 5],
      [1, 2 ** 31],
    ])('extreme cursor (%d, %d) is 200 or 400, never 5xx', async (ms, id) => {
      const raw = Buffer.from(`${ms}.${id}`).toString('base64url');
      const res = await timeline(`?cursor=${raw}`);
      expect([200, 400]).toContain(res.status);
    });

    it('a cursor at the far future returns everything, at the epoch returns nothing', async () => {
      const future = await timeline(`?cursor=${encodeCursor({ createdAt: new Date(Date.UTC(9000, 0, 1)), id: 2 ** 31 - 1 })}`);
      expect(contents(future)).toEqual(['b', 'a']);
      const epoch = await timeline(`?cursor=${encodeCursor({ createdAt: new Date(0), id: 1 })}`);
      expect(epoch.body).toEqual({ items: [], nextCursor: null });
    });

    it('a cursor taken from a follows list is a valid position, not an error', async () => {
      await http().post('/users/bob_02/follow').set('Cookie', aliceCookie).expect(204);
      await http().post('/users/carol_03/follow').set('Cookie', aliceCookie).expect(204);
      const list = await http().get('/users/alice_01/following?limit=1');
      expect(list.body.nextCursor).toEqual(expect.any(String));
      const res = await timeline(`?cursor=${encodeURIComponent(list.body.nextCursor as string)}`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object).sort()).toEqual(PAGE_KEYS);
    });
  });

  describe('authentication', () => {
    it('401 without a cookie', async () => {
      const res = await timeline('', '');
      expect(res.status).toBe(401);
      expect(res.body.statusCode).toBe(401);
      expect(res.body).not.toHaveProperty('items');
    });

    it('401 with a garbage cookie', async () => {
      expect((await timeline('', 'sid=garbage')).status).toBe(401);
    });

    it('401 after logout', async () => {
      await tweet(aliceId, 'mine', at(1));
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      const res = await timeline();
      expect(res.status).toBe(401);
      expect(res.text).not.toContain('mine');
    });

    it('401 beats a bad limit', async () => {
      expect((await timeline('?limit=0', '')).status).toBe(401);
    });
  });
});
