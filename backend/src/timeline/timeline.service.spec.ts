import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { encodeCursor } from '../follows/pagination.js';
import { TimelineService } from './timeline.service.js';

const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
const row = (id: number, n: number, likes = 0, liked = false) => ({
  id,
  content: `t${id}`,
  createdAt: at(n),
  authorId: 7,
  author: { id: 7, username: 'Bob', name: 'Bob' },
  _count: { likes },
  likes: liked ? [{ id: 1000 + id }] : [],
});

function build(rows: ReturnType<typeof row>[] = []) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const prisma = { tweet: { findMany } } as unknown as PrismaService;
  return { service: new TimelineService(prisma), findMany };
}

describe('TimelineService.getTimeline', () => {
  it('queries own + followed tweets, newest first, default limit 20 (+1 probe) with a narrow author select', async () => {
    const { service, findMany } = build();
    const page = await service.getTimeline(5, {});
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(findMany).toHaveBeenCalledWith({
      where: { OR: [{ authorId: 5 }, { author: { followers: { some: { followerId: 5 } } } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 21,
      select: {
        id: true,
        content: true,
        createdAt: true,
        author: { select: { id: true, username: true, name: true } },
        _count: { select: { likes: true } },
        likes: { where: { userId: 5 }, select: { id: true } },
      },
    });
  });

  it('applies the keyset cursor as (createdAt < c) OR (createdAt = c AND id < cid) next to the author filter', async () => {
    const { service, findMany } = build();
    await service.getTimeline(5, { cursor: encodeCursor({ createdAt: at(3), id: 9 }), limit: '2' });
    const arg = findMany.mock.calls[0][0];
    expect(arg.take).toBe(3);
    expect(arg.where).toEqual({
      AND: [
        { OR: [{ authorId: 5 }, { author: { followers: { some: { followerId: 5 } } } }] },
        { OR: [{ createdAt: { lt: at(3) } }, { createdAt: at(3), id: { lt: 9 } }] },
      ],
    });
  });

  it('returns the item shape only and a nextCursor of the last returned item when more rows exist', async () => {
    const { service } = build([row(3, 3, 4, true), row(2, 2), row(1, 1)]);
    const page = await service.getTimeline(5, { limit: '2' });
    expect(page.items).toEqual([
      { id: 3, content: 't3', createdAt: at(3), author: { id: 7, username: 'Bob', name: 'Bob' }, likesCount: 4, likedByMe: true },
      { id: 2, content: 't2', createdAt: at(2), author: { id: 7, username: 'Bob', name: 'Bob' }, likesCount: 0, likedByMe: false },
    ]);
    expect(page.nextCursor).toBe(encodeCursor({ createdAt: at(2), id: 2 }));
  });

  it('nextCursor is null when rows do not exceed the limit', async () => {
    const { service } = build([row(2, 2), row(1, 1)]);
    expect((await service.getTimeline(5, { limit: '2' })).nextCursor).toBeNull();
  });

  it.each([['0'], ['-1'], ['1.5'], ['51'], ['5abc'], [''], [['1', '2']], [5]])(
    'rejects limit %j with 400 and never queries',
    async (limit) => {
      const { service, findMany } = build();
      await expect(service.getTimeline(5, { limit })).rejects.toBeInstanceOf(BadRequestException);
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it.each([[''], ['!!!'], ['abc'], [['a', 'b']]])('rejects cursor %j with 400 and never queries', async (cursor) => {
    const { service, findMany } = build();
    await expect(service.getTimeline(5, { cursor })).rejects.toBeInstanceOf(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
  });
});
