import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeService } from '../realtime/realtime.service.js';
import { LikesService } from './likes.service.js';

function build() {
  const create = vi.fn().mockResolvedValue({});
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const findUnique = vi.fn().mockResolvedValue({ id: 9 });
  const prisma = {
    like: { create, deleteMany },
    tweet: { findUnique },
  } as unknown as PrismaService;
  const realtime = { likeUpdated: vi.fn() };
  return {
    service: new LikesService(prisma, realtime as unknown as RealtimeService),
    create,
    deleteMany,
    findUnique,
    realtime,
  };
}

describe('LikesService.like', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('creates the like for the session user and the tweet', async () => {
    await expect(ctx.service.like(1, 9)).resolves.toBeUndefined();
    expect(ctx.create).toHaveBeenCalledWith({ data: { userId: 1, tweetId: 9 } });
  });

  it('treats a unique violation (already liked / race) as success', async () => {
    ctx.create.mockRejectedValue({ code: 'P2002' });
    await expect(ctx.service.like(1, 9)).resolves.toBeUndefined();
  });

  it('maps an FK violation (unknown or just-deleted tweet) to 404 "Tweet not found"', async () => {
    ctx.create.mockRejectedValue({ code: 'P2003' });
    await expect(ctx.service.like(1, 9)).rejects.toThrow(new NotFoundException({ message: 'Tweet not found' }));
  });

  it('rethrows any other error', async () => {
    const boom = new Error('boom');
    ctx.create.mockRejectedValue(boom);
    await expect(ctx.service.like(1, 9)).rejects.toBe(boom);
  });
});

describe('LikesService.unlike', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('deletes only the pair (user, tweet)', async () => {
    await expect(ctx.service.unlike(1, 9)).resolves.toBeUndefined();
    expect(ctx.findUnique).toHaveBeenCalledWith({ where: { id: 9 }, select: { id: true } });
    expect(ctx.deleteMany).toHaveBeenCalledWith({ where: { userId: 1, tweetId: 9 } });
  });

  it('is idempotent when nothing was liked (count 0 still succeeds)', async () => {
    ctx.deleteMany.mockResolvedValue({ count: 0 });
    await expect(ctx.service.unlike(1, 9)).resolves.toBeUndefined();
  });

  it('404 "Tweet not found" for an unknown tweet and deletes nothing', async () => {
    ctx.findUnique.mockResolvedValue(null);
    await expect(ctx.service.unlike(1, 9)).rejects.toThrow(new NotFoundException({ message: 'Tweet not found' }));
    expect(ctx.deleteMany).not.toHaveBeenCalled();
  });
});

describe('LikesService realtime publishing', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('publishes like.updated for a new like', async () => {
    await ctx.service.like(1, 9);
    expect(ctx.realtime.likeUpdated).toHaveBeenCalledTimes(1);
    expect(ctx.realtime.likeUpdated).toHaveBeenCalledWith(9);
  });

  it('publishes nothing for an already-liked tweet, an unknown tweet or a failure', async () => {
    for (const error of [{ code: 'P2002' }, { code: 'P2003' }, new Error('boom')]) {
      ctx.create.mockRejectedValueOnce(error);
      await ctx.service.like(1, 9).catch(() => undefined);
    }
    expect(ctx.realtime.likeUpdated).not.toHaveBeenCalled();
  });

  it('publishes like.updated when an unlike removed a row, nothing when it removed none', async () => {
    await ctx.service.unlike(1, 9);
    expect(ctx.realtime.likeUpdated).toHaveBeenCalledWith(9);

    ctx.realtime.likeUpdated.mockClear();
    ctx.deleteMany.mockResolvedValue({ count: 0 });
    await ctx.service.unlike(1, 9);
    ctx.findUnique.mockResolvedValue(null);
    await ctx.service.unlike(1, 9).catch(() => undefined);
    expect(ctx.realtime.likeUpdated).not.toHaveBeenCalled();
  });

  it('a throwing publisher never fails like or unlike', async () => {
    ctx.realtime.likeUpdated.mockImplementation(() => {
      throw new Error('ws down');
    });
    await expect(ctx.service.like(1, 9)).resolves.toBeUndefined();
    await expect(ctx.service.unlike(1, 9)).resolves.toBeUndefined();
  });
});
