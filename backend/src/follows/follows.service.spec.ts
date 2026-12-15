import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { FollowsService } from './follows.service.js';
import { encodeCursor } from './pagination.js';

const t0 = new Date('2026-12-16T12:00:00.000Z');
const target = { id: 2, username: 'Bob_02', usernameKey: 'bob_02' };

function build() {
  const findUnique = vi.fn().mockResolvedValue(target);
  const create = vi.fn().mockResolvedValue({});
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const findMany = vi.fn().mockResolvedValue([]);
  const prisma = {
    user: { findUnique },
    follow: { create, deleteMany, findMany },
  } as unknown as PrismaService;
  return { service: new FollowsService(prisma), findUnique, create, deleteMany, findMany };
}

const row = (id: number, minutes: number, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt: new Date(t0.getTime() - minutes * 60_000),
  follower: { id: 100 + id, username: `U${id}`, name: `N${id}`, bio: `B${id}`, avatarFile: null, email: 'x@y.z' },
  following: { id: 200 + id, username: `V${id}`, name: `M${id}`, bio: `C${id}`, avatarFile: null, email: 'x@y.z' },
  ...extra,
});

describe('FollowsService.follow', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('resolves the target by lowercase usernameKey and creates the follow', async () => {
    await expect(ctx.service.follow(1, 'BOB_02')).resolves.toBeUndefined();
    expect(ctx.findUnique).toHaveBeenCalledWith({ where: { usernameKey: 'bob_02' } });
    expect(ctx.create).toHaveBeenCalledWith({ data: { followerId: 1, followingId: 2 } });
  });

  it('404 "User not found" for an unknown user and writes nothing', async () => {
    ctx.findUnique.mockResolvedValue(null);
    await expect(ctx.service.follow(1, 'ghost')).rejects.toThrow(new NotFoundException('User not found'));
    expect(ctx.create).not.toHaveBeenCalled();
  });

  it('400 "You cannot follow yourself" and writes nothing', async () => {
    await expect(ctx.service.follow(2, 'Bob_02')).rejects.toThrow(
      new BadRequestException('You cannot follow yourself'),
    );
    expect(ctx.create).not.toHaveBeenCalled();
  });

  it('treats a unique violation (already following / race) as success', async () => {
    ctx.create.mockRejectedValue({ code: 'P2002' });
    await expect(ctx.service.follow(1, 'bob_02')).resolves.toBeUndefined();
  });

  it('maps an FK violation (target deleted meanwhile) to 404', async () => {
    ctx.create.mockRejectedValue({ code: 'P2003' });
    await expect(ctx.service.follow(1, 'bob_02')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rethrows unexpected errors', async () => {
    const boom = new Error('db down');
    ctx.create.mockRejectedValue(boom);
    await expect(ctx.service.follow(1, 'bob_02')).rejects.toBe(boom);
  });
});

describe('FollowsService.unfollow', () => {
  it('deletes only the (follower, target) pair', async () => {
    const ctx = build();
    await expect(ctx.service.unfollow(1, 'BOB_02')).resolves.toBeUndefined();
    expect(ctx.deleteMany).toHaveBeenCalledWith({ where: { followerId: 1, followingId: 2 } });
  });

  it('stays successful when nothing was deleted', async () => {
    const ctx = build();
    ctx.deleteMany.mockResolvedValue({ count: 0 });
    await expect(ctx.service.unfollow(1, 'bob_02')).resolves.toBeUndefined();
  });

  it('404 for unknown user and 400 for self, deleting nothing', async () => {
    const ctx = build();
    ctx.findUnique.mockResolvedValue(null);
    await expect(ctx.service.unfollow(1, 'ghost')).rejects.toBeInstanceOf(NotFoundException);
    ctx.findUnique.mockResolvedValue(target);
    await expect(ctx.service.unfollow(2, 'bob_02')).rejects.toThrow(
      new BadRequestException('You cannot follow yourself'),
    );
    expect(ctx.deleteMany).not.toHaveBeenCalled();
  });
});

describe('FollowsService lists', () => {
  it('followers: queries followingId, orders by createdAt/id desc, asks limit+1 (default 20)', async () => {
    const ctx = build();
    await ctx.service.listFollowers('BOB_02', {});
    expect(ctx.findUnique).toHaveBeenCalledWith({ where: { usernameKey: 'bob_02' } });
    const arg = ctx.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ followingId: 2 });
    expect(arg.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(arg.take).toBe(21);
  });

  it('following: queries followerId', async () => {
    const ctx = build();
    await ctx.service.listFollowing('bob_02', { limit: '5' });
    const arg = ctx.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ followerId: 2 });
    expect(arg.take).toBe(6);
  });

  it('maps followers to the public item shape and no nextCursor on the last page', async () => {
    const ctx = build();
    ctx.findMany.mockResolvedValue([row(2, 1), row(1, 2)]);
    const res = await ctx.service.listFollowers('bob_02', {});
    expect(res).toEqual({
      items: [
        { id: 102, username: 'U2', name: 'N2', bio: 'B2', avatarUrl: null, followedAt: row(2, 1).createdAt },
        { id: 101, username: 'U1', name: 'N1', bio: 'B1', avatarUrl: null, followedAt: row(1, 2).createdAt },
      ],
      nextCursor: null,
    });
    expect(JSON.stringify(res)).not.toContain('x@y.z');
  });

  it('maps following using the followed user and returns nextCursor of the last kept item', async () => {
    const ctx = build();
    ctx.findMany.mockResolvedValue([row(3, 1), row(2, 2), row(1, 3)]);
    const res = await ctx.service.listFollowing('bob_02', { limit: '2' });
    expect(res.items.map((i) => i.id)).toEqual([203, 202]);
    expect(res.nextCursor).toBe(encodeCursor({ createdAt: row(2, 2).createdAt, id: 2 }));
  });

  it('applies the keyset condition from the cursor', async () => {
    const ctx = build();
    const cursor = encodeCursor({ createdAt: t0, id: 7 });
    await ctx.service.listFollowers('bob_02', { cursor });
    const arg = ctx.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({
      followingId: 2,
      OR: [{ createdAt: { lt: t0 } }, { createdAt: t0, id: { lt: 7 } }],
    });
  });

  it('404 for an unknown user without querying follows', async () => {
    const ctx = build();
    ctx.findUnique.mockResolvedValue(null);
    await expect(ctx.service.listFollowers('ghost', {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctx.service.listFollowing('ghost', {})).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.findMany).not.toHaveBeenCalled();
  });

  it('400 for invalid limit or cursor without querying follows', async () => {
    const ctx = build();
    await expect(ctx.service.listFollowers('bob_02', { limit: '0' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.listFollowing('bob_02', { cursor: 'nope' })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.findMany).not.toHaveBeenCalled();
  });
});

