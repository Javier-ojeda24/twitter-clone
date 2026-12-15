import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'alice@example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };
const carol = { email: 'carol@example.com', username: 'Carol_03', name: 'Carol', password: 'carol-password' };
const NOT_FOUND = { message: 'Tweet not found' };
const ITEM_KEYS = ['author', 'content', 'createdAt', 'id', 'imageUrl', 'likedByMe', 'likesCount'];
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const at = (n: number) => new Date(T0 + n * 60_000);
type Item = { id: number; likesCount: number; likedByMe: boolean };

describe('likes endpoints (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const authed = (req: request.Test, cookie?: string) => (cookie ? req.set('Cookie', cookie) : req);
  const like = (id: string | number, cookie?: string) => authed(http().post(`/tweets/${id}/like`), cookie);
  const unlike = (id: string | number, cookie?: string) => authed(http().delete(`/tweets/${id}/like`), cookie);
  const timeline = (cookie: string, query = '') => http().get(`/timeline${query}`).set('Cookie', cookie);
  const items = async (cookie: string, query = '?limit=50') =>
    (await timeline(cookie, query).expect(200)).body.items as Item[];
  const likeRows = () => t.prisma.like.findMany({ orderBy: { id: 'asc' } });
  const tweet = (authorId: number, content: string, n = 0) =>
    t.prisma.tweet.create({ data: { authorId, content, createdAt: at(n) } });

  let aliceId: number;
  let bobId: number;
  let aliceCookie: string;
  let bobCookie: string;
  let bobTweetId: number;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.like.deleteMany();
    await t.prisma.tweet.deleteMany();
    await t.prisma.follow.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).id;
    bobId = (await register(bob)).id;
    aliceCookie = await cookieFor('alice_01', alice.password);
    bobCookie = await cookieFor('bob_02', bob.password);
    await t.prisma.follow.create({ data: { followerId: aliceId, followingId: bobId } });
    await t.prisma.follow.create({ data: { followerId: bobId, followingId: aliceId } });
    bobTweetId = (await tweet(bobId, 'bobs')).id;
  });

  describe('POST /tweets/:id/like', () => {
    it('204 with an empty body, stores one row, count 1 and likedByMe true only for the liker', async () => {
      const res = await like(bobTweetId, aliceCookie);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(res.body).toEqual({});

      const rows = await likeRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ userId: aliceId, tweetId: bobTweetId });

      const mine = await items(aliceCookie);
      expect(mine).toHaveLength(1);
      expect(Object.keys(mine[0]).sort()).toEqual(ITEM_KEYS);
      expect(mine[0]).toMatchObject({ id: bobTweetId, likesCount: 1, likedByMe: true });
      const theirs = await items(bobCookie);
      expect(theirs[0]).toMatchObject({ id: bobTweetId, likesCount: 1, likedByMe: false });
    });

    it('is idempotent: liking twice stays 204 with a single row', async () => {
      await like(bobTweetId, aliceCookie).expect(204);
      const again = await like(bobTweetId, aliceCookie);
      expect(again.status).toBe(204);
      expect(again.text).toBe('');
      expect(await t.prisma.like.count()).toBe(1);
      expect((await items(aliceCookie))[0].likesCount).toBe(1);
    });

    it('allows liking your own tweet', async () => {
      const own = await tweet(aliceId, 'mine', 1);
      await like(own.id, aliceCookie).expect(204);
      expect((await likeRows()).map((r) => [r.userId, r.tweetId])).toEqual([[aliceId, own.id]]);
      const found = (await items(aliceCookie)).find((i) => i.id === own.id);
      expect(found).toMatchObject({ likesCount: 1, likedByMe: true });
    });

    it('two users liking -> count 2 and each sees their own likedByMe', async () => {
      await like(bobTweetId, aliceCookie).expect(204);
      expect((await items(aliceCookie))[0]).toMatchObject({ likesCount: 1, likedByMe: true });
      expect((await items(bobCookie))[0]).toMatchObject({ likesCount: 1, likedByMe: false });
      await like(bobTweetId, bobCookie).expect(204);
      expect(await t.prisma.like.count()).toBe(2);
      expect((await items(aliceCookie))[0]).toMatchObject({ likesCount: 2, likedByMe: true });
      expect((await items(bobCookie))[0]).toMatchObject({ likesCount: 2, likedByMe: true });
      await unlike(bobTweetId, bobCookie).expect(204);
      expect((await items(aliceCookie))[0]).toMatchObject({ likesCount: 1, likedByMe: true });
      expect((await items(bobCookie))[0]).toMatchObject({ likesCount: 1, likedByMe: false });
    });

    it('concurrent likes by the same user: all 204 and exactly one row', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => like(bobTweetId, aliceCookie)));
      expect(results.map((r) => r.status)).toEqual(Array(8).fill(204));
      expect(await t.prisma.like.count()).toBe(1);
      expect((await items(aliceCookie))[0].likesCount).toBe(1);
    });

    it('404 for an unknown tweet and no row', async () => {
      const res = await like(bobTweetId + 1000, aliceCookie);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
      expect(await t.prisma.like.count()).toBe(0);
    });

    it.each(['01', '0x10', '1e1', '+8', '1.0', '%201', '0', '-1', 'abc', '2147483648', '99999999999999999999'])(
      '404 for the non-canonical id %j and no row',
      async (raw) => {
        const res = await like(raw, aliceCookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
        expect(await t.prisma.like.count()).toBe(0);
      },
    );

    it('aliases of a REAL tweet id (zero-padded, plus, decimal, hex, exponent, space) 404 and never like it', async () => {
      const id = bobTweetId;
      const aliases = [`0${id}`, `+${id}`, `${id}.0`, `0x${id.toString(16)}`, `%20${id}`, `${id}e0`];
      for (const alias of aliases) {
        const res = await like(alias, aliceCookie);
        expect(res.status, alias).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
      }
      expect(await t.prisma.like.count()).toBe(0);
    });

    it('401 without session, with a garbage cookie and after logout; no row', async () => {
      expect((await like(bobTweetId)).status).toBe(401);
      expect((await like(bobTweetId, 'sid=garbage')).status).toBe(401);
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await like(bobTweetId, aliceCookie)).status).toBe(401);
      expect(await t.prisma.like.count()).toBe(0);
    });
  });

  describe('DELETE /tweets/:id/like', () => {
    it('204 with an empty body and removes the row; count drops and likedByMe becomes false', async () => {
      await like(bobTweetId, aliceCookie).expect(204);
      const res = await unlike(bobTweetId, aliceCookie);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await t.prisma.like.count()).toBe(0);
      expect((await items(aliceCookie))[0]).toMatchObject({ likesCount: 0, likedByMe: false });
    });

    it('204 when the tweet was not liked, and keeps other users likes', async () => {
      await like(bobTweetId, bobCookie).expect(204);
      const res = await unlike(bobTweetId, aliceCookie);
      expect(res.status).toBe(204);
      expect((await likeRows()).map((r) => r.userId)).toEqual([bobId]);
    });

    it('404 for an unknown tweet', async () => {
      const res = await unlike(bobTweetId + 1000, aliceCookie);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
    });

    it.each(['01', '0x10', '1e1', '+8', '1.0', '%201', '0', 'abc', '2147483648'])(
      '404 for the non-canonical id %j and keeps existing likes',
      async (raw) => {
        await like(bobTweetId, aliceCookie).expect(204);
        const res = await unlike(raw, aliceCookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
        expect(await t.prisma.like.count()).toBe(1);
      },
    );

    it('aliases of a REAL liked tweet id 404 and do not unlike it', async () => {
      await like(bobTweetId, aliceCookie).expect(204);
      const id = bobTweetId;
      for (const alias of [`0${id}`, `+${id}`, `${id}.0`, `0x${id.toString(16)}`, `%20${id}`, `${id}e0`]) {
        const res = await unlike(alias, aliceCookie);
        expect(res.status, alias).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
      }
      expect(await t.prisma.like.count()).toBe(1);
    });

    it('401 without session, with a garbage cookie and after logout; the like stays', async () => {
      await like(bobTweetId, aliceCookie).expect(204);
      expect((await unlike(bobTweetId)).status).toBe(401);
      expect((await unlike(bobTweetId, 'sid=garbage')).status).toBe(401);
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await unlike(bobTweetId, aliceCookie)).status).toBe(401);
      expect(await t.prisma.like.count()).toBe(1);
    });
  });

  describe('cascades and counters', () => {
    it('deleting the tweet through the API removes its likes and keeps the others', async () => {
      const other = await tweet(bobId, 'other', 1);
      await like(bobTweetId, aliceCookie).expect(204);
      await like(other.id, aliceCookie).expect(204);
      await http().delete(`/tweets/${bobTweetId}`).set('Cookie', bobCookie).expect(204);
      expect((await likeRows()).map((r) => r.tweetId)).toEqual([other.id]);
      expect((await like(bobTweetId, aliceCookie)).status).toBe(404);
    });

    it('deleting a user removes their likes and lowers the counts', async () => {
      const carolId = (await register(carol)).id;
      const carolCookie = await cookieFor('carol_03', carol.password);
      await t.prisma.follow.create({ data: { followerId: carolId, followingId: bobId } });
      await like(bobTweetId, aliceCookie).expect(204);
      await like(bobTweetId, carolCookie).expect(204);
      expect((await items(bobCookie))[0].likesCount).toBe(2);

      await t.prisma.user.delete({ where: { id: carolId } });

      expect(await t.prisma.like.count()).toBe(1);
      expect((await items(bobCookie))[0].likesCount).toBe(1);
    });

    it('counts and likedByMe match the rows across a 3-page timeline', async () => {
      const ids: number[] = [];
      for (let i = 0; i < 5; i++) {
        ids.push((await tweet(i % 2 ? aliceId : bobId, `t${i}`, i + 1)).id);
      }
      await t.prisma.like.createMany({
        data: [
          { userId: aliceId, tweetId: ids[1] },
          { userId: bobId, tweetId: ids[1] },
          { userId: aliceId, tweetId: ids[2] },
          { userId: aliceId, tweetId: ids[3] },
          { userId: bobId, tweetId: ids[3] },
          { userId: bobId, tweetId: ids[4] },
        ],
      });

      const seen: Item[] = [];
      let query = '?limit=2';
      let pages = 0;
      for (;;) {
        const res = await timeline(aliceCookie, query).expect(200);
        pages++;
        seen.push(...(res.body.items as Item[]));
        if (res.body.nextCursor === null) break;
        query = `?limit=2&cursor=${encodeURIComponent(res.body.nextCursor as string)}`;
      }
      expect(pages).toBe(3);
      expect(seen).toHaveLength(6);
      for (const item of seen) {
        const rows = await t.prisma.like.findMany({ where: { tweetId: item.id } });
        expect(item.likesCount).toBe(rows.length);
        expect(item.likedByMe).toBe(rows.some((r) => r.userId === aliceId));
      }
      expect(seen.reduce((n, i) => n + i.likesCount, 0)).toBe(6);
      expect(seen.filter((i) => i.likedByMe)).toHaveLength(3);
    });
  });
});
