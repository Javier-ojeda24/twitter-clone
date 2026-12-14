import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestDatabase,
  TestDatabase,
} from '../../test/helpers/test-database.js';
import { PrismaService } from './prisma.service.js';

const userData = (overrides: Record<string, unknown> = {}) => ({
  email: 'alice@example.com',
  username: 'Alice_01',
  usernameKey: 'alice_01',
  name: 'Alice',
  passwordHash: 'hash',
  ...overrides,
});

describe('User and Session models', () => {
  let database: TestDatabase;
  let prisma: PrismaService;

  beforeAll(async () => {
    database = createTestDatabase();
    const config = {
      getOrThrow: () => database.url,
    } as unknown as ConfigService;
    prisma = new PrismaService(config);
    await prisma.onModuleInit();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
    database.cleanup();
  });

  beforeEach(async () => {
    await prisma.tweet.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
  });

  it('stores a user with an empty bio by default', async () => {
    const user = await prisma.user.create({ data: userData() });

    expect(user.bio).toBe('');
    expect(user.username).toBe('Alice_01');
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('rejects a second user with the same email', async () => {
    await prisma.user.create({ data: userData() });

    await expect(
      prisma.user.create({
        data: userData({ username: 'bob', usernameKey: 'bob' }),
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.user.count()).toBe(1);
  });

  it('rejects a second user with the same case-insensitive username key', async () => {
    await prisma.user.create({ data: userData() });

    await expect(
      prisma.user.create({
        data: userData({ email: 'other@example.com', username: 'ALICE_01' }),
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.user.count()).toBe(1);
  });

  it('deletes the sessions of a deleted user', async () => {
    const user = await prisma.user.create({ data: userData() });
    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: 'token-hash',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await prisma.user.delete({ where: { id: user.id } });

    expect(await prisma.session.count()).toBe(0);
  });

  it('rejects two sessions with the same token hash', async () => {
    const user = await prisma.user.create({ data: userData() });
    const session = {
      userId: user.id,
      tokenHash: 'same-hash',
      expiresAt: new Date(Date.now() + 60_000),
    };
    await prisma.session.create({ data: session });

    await expect(
      prisma.session.create({ data: session }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  describe('Tweet model', () => {
    const makeUser = (n: string) =>
      prisma.user.create({
        data: userData({
          email: `${n}@example.com`,
          username: n,
          usernameKey: n,
        }),
      });

    it('stores a tweet with its author and a creation date', async () => {
      const user = await makeUser('alice');

      const tweet = await prisma.tweet.create({
        data: { authorId: user.id, content: 'hello' },
      });

      expect(tweet).toMatchObject({ authorId: user.id, content: 'hello' });
      expect(tweet.id).toBeGreaterThan(0);
      expect(tweet.createdAt).toBeInstanceOf(Date);
    });

    it('rejects a tweet whose author does not exist', async () => {
      await expect(
        prisma.tweet.create({ data: { authorId: 9999, content: 'orphan' } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(await prisma.tweet.count()).toBe(0);
    });

    it('creates the timeline indexes on authorId+createdAt and createdAt', async () => {
      const rows = await prisma.$queryRawUnsafe<{ name: string }[]>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'Tweet'",
      );
      const names = rows.map((r) => r.name);
      expect(names).toContain('Tweet_authorId_createdAt_idx');
      expect(names).toContain('Tweet_createdAt_idx');

      const columns = async (index: string) =>
        (
          await prisma.$queryRawUnsafe<{ name: string }[]>(
            `PRAGMA index_info("${index}")`,
          )
        ).map((c) => c.name);
      expect(await columns('Tweet_authorId_createdAt_idx')).toEqual([
        'authorId',
        'createdAt',
      ]);
      expect(await columns('Tweet_createdAt_idx')).toEqual(['createdAt']);
    });

    it('deletes the tweets of a deleted user and keeps the others', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      await prisma.tweet.create({
        data: { authorId: alice.id, content: 'a1' },
      });
      await prisma.tweet.create({
        data: { authorId: alice.id, content: 'a2' },
      });
      await prisma.tweet.create({ data: { authorId: bob.id, content: 'b1' } });

      await prisma.user.delete({ where: { id: alice.id } });

      const left = await prisma.tweet.findMany();
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({ authorId: bob.id, content: 'b1' });
    });
  });

  describe('Follow model', () => {
    const makeUser = (n: string) =>
      prisma.user.create({
        data: userData({
          email: `${n}@example.com`,
          username: n,
          usernameKey: n,
        }),
      });
    const columns = async (index: string) =>
      (
        await prisma.$queryRawUnsafe<{ name: string }[]>(
          `PRAGMA index_info("${index}")`,
        )
      ).map((c) => c.name);

    it('stores a follow with both users and a creation date', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');

      const follow = await prisma.follow.create({
        data: { followerId: alice.id, followingId: bob.id },
      });

      expect(follow).toMatchObject({
        followerId: alice.id,
        followingId: bob.id,
      });
      expect(follow.id).toBeGreaterThan(0);
      expect(follow.createdAt).toBeInstanceOf(Date);
    });

    it('rejects a duplicate (follower, following) pair but allows the reverse', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const pair = { followerId: alice.id, followingId: bob.id };
      await prisma.follow.create({ data: pair });

      await expect(prisma.follow.create({ data: pair })).rejects.toMatchObject({
        code: 'P2002',
      });
      await prisma.follow.create({
        data: { followerId: bob.id, followingId: alice.id },
      });
      expect(await prisma.follow.count()).toBe(2);
    });

    it('rejects a follow whose follower or following does not exist', async () => {
      const alice = await makeUser('alice');

      await expect(
        prisma.follow.create({ data: { followerId: 9999, followingId: alice.id } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      await expect(
        prisma.follow.create({ data: { followerId: alice.id, followingId: 9999 } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(await prisma.follow.count()).toBe(0);
    });

    it('deletes the follows where a deleted user is follower or followed, keeps the rest', async () => {
      const alice = await makeUser('alice');
      const bob = await makeUser('bob');
      const carol = await makeUser('carol');
      await prisma.follow.create({ data: { followerId: alice.id, followingId: bob.id } });
      await prisma.follow.create({ data: { followerId: carol.id, followingId: alice.id } });
      await prisma.follow.create({ data: { followerId: bob.id, followingId: carol.id } });

      await prisma.user.delete({ where: { id: alice.id } });

      const left = await prisma.follow.findMany();
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({ followerId: bob.id, followingId: carol.id });
    });

    it('creates the unique pair index and the lookup indexes', async () => {
      const rows = await prisma.$queryRawUnsafe<{ name: string }[]>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'Follow'",
      );
      const names = rows.map((r) => r.name);
      expect(names).toContain('Follow_followerId_followingId_key');
      expect(names).toContain('Follow_followingId_idx');
      expect(names).toContain('Follow_followerId_createdAt_idx');

      expect(await columns('Follow_followerId_followingId_key')).toEqual([
        'followerId',
        'followingId',
      ]);
      expect(await columns('Follow_followingId_idx')).toEqual(['followingId']);
      expect(await columns('Follow_followerId_createdAt_idx')).toEqual([
        'followerId',
        'createdAt',
      ]);
    });
  });
});
