import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordService } from '../../src/auth/password.service.js';
import { SAMPLE_PASSWORD, buildSeedPlan } from '../../src/seed/seed.plan.js';
import { runSeed } from '../../src/seed/seed.service.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const points = (s: string) => [...s].length;

describe('seed (e2e)', () => {
  let t: TestApp;
  let first: Awaited<ReturnType<typeof runSeed>>;
  const http = () => request(t.app.getHttpServer());
  const seed = () => runSeed(t.prisma, t.app.get(PasswordService));
  const counts = async () => ({
    users: await t.prisma.user.count(),
    tweets: await t.prisma.tweet.count(),
    follows: await t.prisma.follow.count(),
    likes: await t.prisma.like.count(),
  });
  const cookieFor = async (email: string) => {
    const res = await http().post('/auth/login').send({ identifier: email, password: SAMPLE_PASSWORD }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };

  beforeAll(async () => {
    t = await createTestApp();
    first = await seed();
  }, 60_000);

  afterAll(async () => {
    await t.close();
  });

  it('reports what it created', async () => {
    const c = await counts();
    expect(first.users).toEqual({ created: c.users, total: c.users });
    expect(first.tweets).toEqual({ created: c.tweets, total: c.tweets });
    expect(first.follows).toEqual({ created: c.follows, total: c.follows });
    expect(first.likes).toEqual({ created: c.likes, total: c.likes });
  });

  it('creates >= 12 users, each with a tweet and an argon2id password hash', async () => {
    const users = await t.prisma.user.findMany({ include: { _count: { select: { tweets: true } } } });
    expect(users.length).toBeGreaterThanOrEqual(12);
    for (const u of users) {
      expect(u._count.tweets).toBeGreaterThanOrEqual(1);
      expect(u.passwordHash).toMatch(/^\$argon2id\$/);
      expect(u.email).toMatch(/@example\.com$/);
    }
  });

  it('creates >= 60 tweets of 1-280 code points over >= 3 distinct days', async () => {
    const tweets = await t.prisma.tweet.findMany();
    expect(tweets.length).toBeGreaterThanOrEqual(60);
    for (const tw of tweets) {
      expect(points(tw.content)).toBeGreaterThanOrEqual(1);
      expect(points(tw.content)).toBeLessThanOrEqual(280);
      expect(tw.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
    }
    const days = new Set(tweets.map((tw) => tw.createdAt.toISOString().slice(0, 10)));
    expect(days.size).toBeGreaterThanOrEqual(3);
  });

  it('gives every user >= 2 followers and followings, no self-follows or duplicates', async () => {
    const users = await t.prisma.user.findMany({
      include: { _count: { select: { followers: true, following: true } } },
    });
    for (const u of users) {
      expect(u._count.followers).toBeGreaterThanOrEqual(2);
      expect(u._count.following).toBeGreaterThanOrEqual(2);
    }
    const follows = await t.prisma.follow.findMany();
    expect(follows.some((f) => f.followerId === f.followingId)).toBe(false);
    expect(new Set(follows.map((f) => `${f.followerId}>${f.followingId}`)).size).toBe(follows.length);
  });

  it('creates >= 100 likes without duplicate pairs and without self-likes', async () => {
    const likes = await t.prisma.like.findMany({ include: { tweet: true } });
    expect(likes.length).toBeGreaterThanOrEqual(100);
    expect(new Set(likes.map((l) => `${l.userId}|${l.tweetId}`)).size).toBe(likes.length);
    expect(likes.some((l) => l.userId === l.tweet.authorId)).toBe(false);
  });

  it('lets a seed user log in through the API with the sample password', async () => {
    const res = await http()
      .post('/auth/login')
      .send({ identifier: 'ana@example.com', password: SAMPLE_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('ana@example.com');
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/^sid=/);
  });

  it('shows a non-empty first timeline page with like fields to the seed users', async () => {
    const last = buildSeedPlan(new Date()).users.at(-1)!.email;
    for (const email of ['ana@example.com', last]) {
      const res = await http().get('/timeline').set('Cookie', await cookieFor(email)).expect(200);
      expect(res.body.items.length).toBeGreaterThan(0);
      for (const item of res.body.items) {
        expect(typeof item.likesCount).toBe('number');
        expect(typeof item.likedByMe).toBe('boolean');
      }
    }
  });

  it('exposes profile counts that match the stored rows', async () => {
    const users = await t.prisma.user.findMany();
    for (const u of users) {
      const res = await http().get(`/users/${u.username}`).expect(200);
      expect(res.body.followersCount).toBe(await t.prisma.follow.count({ where: { followingId: u.id } }));
      expect(res.body.followingCount).toBe(await t.prisma.follow.count({ where: { followerId: u.id } }));
    }
  });

  it('is idempotent: a second run creates nothing and leaves counts and hashes identical', async () => {
    const hashes = async () => (await t.prisma.user.findMany({ orderBy: { id: 'asc' } })).map((u) => u.passwordHash);
    const before = await counts();
    const hashesBefore = await hashes();

    const second = await seed();

    expect(await counts()).toEqual(before);
    expect(second.users).toEqual({ created: 0, total: before.users });
    expect(second.tweets).toEqual({ created: 0, total: before.tweets });
    expect(second.follows).toEqual({ created: 0, total: before.follows });
    expect(second.likes).toEqual({ created: 0, total: before.likes });
    expect(await hashes()).toEqual(hashesBefore);
  }, 60_000);

  it('completes a partially seeded database without duplicating anything', async () => {
    const before = await counts();
    const victim = await t.prisma.user.findUniqueOrThrow({ where: { email: 'ben@example.com' } });
    await t.prisma.like.deleteMany({ where: { userId: victim.id } });
    await t.prisma.tweet.deleteMany({ where: { authorId: victim.id } });
    expect((await counts()).tweets).toBeLessThan(before.tweets);

    const again = await seed();

    expect(await counts()).toEqual(before);
    expect(again.users.created).toBe(0);
    expect(again.tweets.created).toBeGreaterThan(0);
  }, 60_000);
});
