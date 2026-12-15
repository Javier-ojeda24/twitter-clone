import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createTestDatabase,
  TestDatabase,
} from '../../test/helpers/test-database.js';
import { MediaService } from '../media/media.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeService } from '../realtime/realtime.service.js';
import { TweetsService } from './tweets.service.js';

describe('TweetsService', () => {
  let database: TestDatabase;
  let prisma: PrismaService;
  let service: TweetsService;
  const realtime = { tweetCreated: vi.fn(), tweetDeleted: vi.fn(), likeUpdated: vi.fn() };
  let aliceId: number;
  let bobId: number;

  beforeAll(async () => {
    database = createTestDatabase();
    prisma = new PrismaService({
      getOrThrow: () => database.url,
    } as unknown as ConfigService);
    await prisma.onModuleInit();
    service = new TweetsService(prisma, { save: vi.fn(), remove: vi.fn() } as unknown as MediaService, realtime as unknown as RealtimeService);
  });
  afterAll(async () => {
    await prisma.onModuleDestroy();
    database.cleanup();
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.tweet.deleteMany();
    await prisma.user.deleteMany();
    const mk = (n: string) =>
      prisma.user.create({
        data: {
          email: `${n}@example.com`,
          username: n,
          usernameKey: n,
          name: n.toUpperCase(),
          passwordHash: 'secret-hash',
        },
      });
    aliceId = (await mk('alice')).id;
    bobId = (await mk('bob')).id;
  });

  describe('create', () => {
    it('stores the tweet for the given author and returns only public fields', async () => {
      const view = await service.create(aliceId, { content: 'hello' });

      expect(Object.keys(view).sort()).toEqual([
        'author',
        'content',
        'createdAt',
        'id',
        'imageUrl',
        'likedByMe',
        'likesCount',
      ]);
      expect(view.likesCount).toBe(0);
      expect(view.likedByMe).toBe(false);
      expect(view.author).toEqual({
        id: aliceId,
        username: 'alice',
        name: 'ALICE',
        avatarUrl: null,
      });
      expect(view.content).toBe('hello');
      expect(view.createdAt).toBeInstanceOf(Date);
      const rows = await prisma.tweet.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: view.id,
        authorId: aliceId,
        content: 'hello',
      });
    });
  });

  describe('create with an image', () => {
    const image = { buffer: Buffer.alloc(4), size: 4 };
    const build = (save: () => Promise<string>) => {
      const media = { save: vi.fn(save), remove: vi.fn() };
      return { media, svc: new TweetsService(prisma, media as unknown as MediaService, realtime as unknown as RealtimeService) };
    };

    it('stores the saved name and returns its public url', async () => {
      const { svc, media } = build(() => Promise.resolve(`${'a'.repeat(32)}.png`));
      const view = await svc.create(aliceId, { content: 'pic' }, image);
      expect(view.imageUrl).toBe(`/media/${'a'.repeat(32)}.png`);
      expect(media.remove).not.toHaveBeenCalled();
    });

    it('removes the file when the insert fails', async () => {
      const { svc, media } = build(() => Promise.resolve(`${'b'.repeat(32)}.png`));
      await expect(svc.create(999999, { content: 'pic' }, image)).rejects.toBeDefined();
      expect(media.remove).toHaveBeenCalledWith(`${'b'.repeat(32)}.png`);
      expect(await prisma.tweet.count()).toBe(0);
    });

    it('removes the image file of a deleted tweet only after the row is gone', async () => {
      const name = `${'c'.repeat(32)}.jpg`;
      const { svc, media } = build(() => Promise.resolve(name));
      const view = await svc.create(aliceId, { content: 'pic' }, image);
      await svc.remove(aliceId, view.id);
      expect(media.remove).toHaveBeenCalledWith(name);
    });
  });

  describe('remove', () => {
    it('deletes an own tweet and leaves the others', async () => {
      const mine = await prisma.tweet.create({
        data: { authorId: aliceId, content: 'mine' },
      });
      const theirs = await prisma.tweet.create({
        data: { authorId: bobId, content: 'theirs' },
      });

      await expect(service.remove(aliceId, mine.id)).resolves.toBeUndefined();

      expect((await prisma.tweet.findMany()).map((t) => t.id)).toEqual([
        theirs.id,
      ]);
    });

    it('throws 404 for an unknown id and changes nothing', async () => {
      await prisma.tweet.create({
        data: { authorId: bobId, content: 'theirs' },
      });

      await expect(service.remove(aliceId, 9999)).rejects.toThrow(
        new NotFoundException({ message: 'Tweet not found' }),
      );
      expect(await prisma.tweet.count()).toBe(1);
    });

    it("throws 403 for someone else's tweet and keeps the row", async () => {
      const theirs = await prisma.tweet.create({
        data: { authorId: bobId, content: 'theirs' },
      });

      await expect(service.remove(aliceId, theirs.id)).rejects.toThrow(
        new ForbiddenException({
          message: 'You can only delete your own tweets',
        }),
      );
      expect(
        await prisma.tweet.findUnique({ where: { id: theirs.id } }),
      ).not.toBeNull();
    });

    it('answers 404, not a server error, when the tweet vanishes between check and delete', async () => {
      const mine = await prisma.tweet.create({
        data: { authorId: aliceId, content: 'mine' },
      });
      const find = vi.spyOn(prisma.tweet, 'findUnique');
      // Simulates a concurrent delete: the tweet is read, then removed before our delete runs.
      find.mockImplementationOnce((() => {
        const found = Promise.resolve({ authorId: aliceId });
        return found.then(async (row) => {
          await prisma.tweet.delete({ where: { id: mine.id } });
          return row;
        });
      }) as unknown as typeof prisma.tweet.findUnique);
      try {
        await expect(service.remove(aliceId, mine.id)).rejects.toThrow(
          new NotFoundException({ message: 'Tweet not found' }),
        );
      } finally {
        find.mockRestore();
      }
      expect(await prisma.tweet.count()).toBe(0);
    });
  });

  describe('realtime publishing', () => {
    it('publishes tweet.created with the created view after the insert', async () => {
      const view = await service.create(aliceId, { content: 'hello' });
      expect(realtime.tweetCreated).toHaveBeenCalledTimes(1);
      expect(realtime.tweetCreated).toHaveBeenCalledWith(aliceId, view);
      expect(await prisma.tweet.count()).toBe(1);
    });

    it('publishes nothing when the insert fails', async () => {
      const create = vi.spyOn(prisma.tweet, 'create').mockRejectedValueOnce(new Error('db'));
      try {
        await expect(service.create(aliceId, { content: 'x' })).rejects.toThrow('db');
      } finally {
        create.mockRestore();
      }
      expect(realtime.tweetCreated).not.toHaveBeenCalled();
    });

    it('a throwing publisher does not fail create or remove', async () => {
      realtime.tweetCreated.mockImplementationOnce(() => {
        throw new Error('ws down');
      });
      const view = await service.create(aliceId, { content: 'x' });
      realtime.tweetDeleted.mockImplementationOnce(() => {
        throw new Error('ws down');
      });
      await expect(service.remove(aliceId, view.id)).resolves.toBeUndefined();
    });

    it('publishes tweet.deleted only when a row was really deleted', async () => {
      const mine = await prisma.tweet.create({ data: { authorId: aliceId, content: 'mine' } });
      await service.remove(aliceId, mine.id);
      expect(realtime.tweetDeleted).toHaveBeenCalledWith(aliceId, mine.id);

      realtime.tweetDeleted.mockClear();
      await expect(service.remove(aliceId, mine.id)).rejects.toThrow(NotFoundException);
      const theirs = await prisma.tweet.create({ data: { authorId: bobId, content: 'theirs' } });
      await expect(service.remove(aliceId, theirs.id)).rejects.toThrow(ForbiddenException);
      expect(realtime.tweetDeleted).not.toHaveBeenCalled();
    });
  });
});
