import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = {
  email: 'alice@example.com',
  username: 'Alice_01',
  name: 'Alice',
  password: 'correct-horse',
};
const bob = {
  email: 'bob@example.com',
  username: 'Bob_02',
  name: 'Bob',
  password: 'battery-staple',
};
const TWEET_KEYS = ['author', 'content', 'createdAt', 'id', 'imageUrl', 'likedByMe', 'likesCount'];
const NOT_FOUND = { message: 'Tweet not found' };
const FORBIDDEN = { message: 'You can only delete your own tweets' };

describe('tweets endpoints (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as {
      id: number;
    };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http()
      .post('/auth/login')
      .send({ identifier, password })
      .expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const post = (cookie: string | undefined, body: unknown) => {
    const req = http().post('/tweets');
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };
  const del = (cookie: string | undefined, id: string | number) => {
    const req = http().delete(`/tweets/${id}`);
    if (cookie) req.set('Cookie', cookie);
    return req;
  };

  let aliceId: number;
  let bobId: number;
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
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).id;
    bobId = (await register(bob)).id;
    aliceCookie = await cookieFor('alice_01', alice.password);
    bobCookie = await cookieFor('bob_02', bob.password);
  });

  describe('POST /tweets', () => {
    it('201 creates the tweet for the session user with the exact public body', async () => {
      const before = Date.now();
      const res = await post(aliceCookie, { content: 'Hello world' });

      expect(res.status).toBe(201);
      expect(Object.keys(res.body as object).sort()).toEqual(TWEET_KEYS);
      expect(res.body.likesCount).toBe(0);
      expect(res.body.likedByMe).toBe(false);
      const body = res.body as {
        id: number;
        content: string;
        createdAt: string;
        author: object;
      };
      expect(body.content).toBe('Hello world');
      expect(body.author).toEqual({
        id: aliceId,
        username: 'Alice_01',
        name: 'Alice',
        avatarUrl: null,
      });
      expect(Date.parse(body.createdAt)).toBeGreaterThanOrEqual(before - 2000);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('email');
      expect(text).not.toContain('passwordHash');

      const rows = await t.prisma.tweet.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: body.id,
        authorId: aliceId,
        content: 'Hello world',
      });
    });

    it('takes the author from the session, not from another user', async () => {
      const res = await post(bobCookie, { content: 'bob here' });

      expect(res.status).toBe(201);
      expect((res.body as { author: { id: number } }).author.id).toBe(bobId);
      expect((await t.prisma.tweet.findMany()).map((r) => r.authorId)).toEqual([
        bobId,
      ]);
    });

    it.each([
      ['280 characters', 'a'.repeat(280)],
      ['280 emoji (code points)', '😀'.repeat(280)],
    ])('201 accepts %s and stores them intact', async (_l, content) => {
      const res = await post(aliceCookie, { content });
      expect(res.status).toBe(201);
      expect((res.body as { content: string }).content).toBe(content);
      expect((await t.prisma.tweet.findMany()).map((r) => r.content)).toEqual([
        content,
      ]);
    });

    it('201 trims leading and trailing whitespace before storing', async () => {
      const res = await post(aliceCookie, { content: '  \n padded text \t ' });
      expect(res.status).toBe(201);
      expect((res.body as { content: string }).content).toBe('padded text');
      expect((await t.prisma.tweet.findMany())[0].content).toBe('padded text');
    });

    it.each([
      ['281 characters', { content: 'a'.repeat(281) }],
      ['281 emoji', { content: '😀'.repeat(281) }],
      ['empty', { content: '' }],
      ['whitespace only', { content: ' \n\t ' }],
      ['missing content', {}],
      ['number', { content: 5 }],
      ['null', { content: null }],
      ['array', { content: ['hi'] }],
      ['object', { content: { a: 1 } }],
      ['unknown field authorId', { content: 'hi', authorId: 999 }],
      ['unknown field author', { content: 'hi', author: { id: 999 } }],
      ['unknown field id', { content: 'hi', id: 1 }],
    ])('400 rejects %s and creates nothing', async (_l, body) => {
      const res = await post(aliceCookie, body);
      expect(res.status).toBe(400);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('401 without cookie, with a garbage cookie, and after logout; nothing created', async () => {
      expect((await post(undefined, { content: 'hi' })).status).toBe(401);
      expect((await post('sid=garbage', { content: 'hi' })).status).toBe(401);

      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await post(aliceCookie, { content: 'hi' })).status).toBe(401);
      expect(await t.prisma.tweet.count()).toBe(0);
    });
  });

  describe('DELETE /tweets/:id', () => {
    const seed = (authorId: number, content = 'tweet') =>
      t.prisma.tweet.create({ data: { authorId, content } });

    it('204 deletes own tweet with no body; other tweets untouched', async () => {
      const mine = await seed(aliceId, 'mine');
      const theirs = await seed(bobId, 'theirs');

      const res = await del(aliceCookie, mine.id);

      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(
        await t.prisma.tweet.findUnique({ where: { id: mine.id } }),
      ).toBeNull();
      expect(
        await t.prisma.tweet.findUnique({ where: { id: theirs.id } }),
      ).not.toBeNull();
    });

    it("403 for someone else's tweet; row untouched", async () => {
      const theirs = await seed(bobId, 'theirs');

      const res = await del(aliceCookie, theirs.id);

      expect(res.status).toBe(403);
      expect(res.body).toEqual(FORBIDDEN);
      expect(
        await t.prisma.tweet.findUnique({ where: { id: theirs.id } }),
      ).toMatchObject({
        authorId: bobId,
        content: 'theirs',
      });
    });

    it('404 for an unknown id; existing tweets untouched', async () => {
      await seed(bobId);
      const res = await del(aliceCookie, 123456);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(NOT_FOUND);
      expect(await t.prisma.tweet.count()).toBe(1);
    });

    it.each(['abc', '0', '-1', '1.5', '99999999999999999999', '2147483648'])(
      '404 for id %s, never 400 or 500; rows untouched',
      async (id) => {
        await seed(aliceId);
        const res = await del(aliceCookie, id);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
        expect(await t.prisma.tweet.count()).toBe(1);
      },
    );

    it.each([
      ['leading zero', (id: number) => `0${id}`],
      ['plus sign', (id: number) => `+${id}`],
      ['decimal point', (id: number) => `${id}.`],
      ['decimal zero', (id: number) => `${id}.0`],
      ['exponent', (id: number) => `${id}e0`],
      ['hexadecimal', (id: number) => `0x${id.toString(16)}`],
      ['binary', (id: number) => `0b${id.toString(2)}`],
      ['octal', (id: number) => `0o${id.toString(8)}`],
      ['leading space', (id: number) => `%20${id}`],
      ['trailing space', (id: number) => `${id}%20`],
    ])(
      '404 for a non-canonical alias of an existing id (%s); the tweet is not deleted',
      async (_label, alias) => {
        const mine = await seed(aliceId);
        const res = await del(aliceCookie, alias(mine.id));
        expect(res.status).toBe(404);
        expect(res.body).toEqual(NOT_FOUND);
        expect(await t.prisma.tweet.count()).toBe(1);
      },
    );

    it('deleting twice: 204 then 404', async () => {
      const mine = await seed(aliceId);
      expect((await del(aliceCookie, mine.id)).status).toBe(204);
      const second = await del(aliceCookie, mine.id);
      expect(second.status).toBe(404);
      expect(second.body).toEqual(NOT_FOUND);
    });

    it('concurrent deletes of the same tweet: one 204, the rest 404, never 500', async () => {
      const mine = await seed(aliceId);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => del(aliceCookie, mine.id)),
      );
      const codes = results.map((r) => r.status).sort((a, b) => a - b);
      expect(codes.filter((c) => c === 204)).toHaveLength(1);
      expect(codes.filter((c) => c === 404)).toHaveLength(4);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('401 without cookie, garbage cookie, and after logout; row untouched', async () => {
      const mine = await seed(aliceId);
      expect((await del(undefined, mine.id)).status).toBe(401);
      expect((await del('sid=garbage', mine.id)).status).toBe(401);
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await del(aliceCookie, mine.id)).status).toBe(401);
      expect(await t.prisma.tweet.count()).toBe(1);
    });

    it("deleting a user removes only that user's tweets", async () => {
      await seed(aliceId, 'a1');
      await seed(aliceId, 'a2');
      const keep = await seed(bobId, 'b1');

      await t.prisma.user.delete({ where: { id: aliceId } });

      expect((await t.prisma.tweet.findMany()).map((r) => r.id)).toEqual([
        keep.id,
      ]);
      expect((await del(bobCookie, keep.id)).status).toBe(204);
    });
  });
});
