import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { encodeCursor } from '../follows/pagination.js';
import { TimelineService, toStoredDateTime } from './timeline.service.js';

const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
const row = (id: number, n: number, likes = 0, liked = false) => ({
  id,
  content: `t${id}`,
  createdAt: at(n),
  authorId: 7,
  imageFile: null,
  author: { id: 7, username: 'Bob', name: 'Bob', avatarFile: null },
  _count: { likes },
  likes: liked ? [{ id: 1000 + id }] : [],
});

/** Rows come back in this (page) order; the raw query returns the ids, findMany the unordered rows. */
function build(rows: ReturnType<typeof row>[] = []) {
  const queryRaw = vi.fn().mockResolvedValue(rows.map((r) => ({ id: BigInt(r.id) })));
  const findMany = vi.fn().mockResolvedValue([...rows].reverse());
  const userFindUnique = vi.fn().mockResolvedValue({ id: 9 });
  const prisma = {
    tweet: { findMany },
    user: { findUnique: userFindUnique },
    $queryRaw: queryRaw,
  } as unknown as PrismaService;
  return { service: new TimelineService(prisma), findMany, queryRaw, userFindUnique };
}

/** Flattened SQL text and bound values of the Prisma.sql object passed to $queryRaw. */
const sqlOf = (queryRaw: ReturnType<typeof vi.fn>) => {
  const q = queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
  return { sql: q.sql.replace(/\s+/g, ' '), values: q.values };
};

describe('TimelineService.getTimeline SQL regression', () => {
  it('keeps the exact page-id statement (no cursor) so GET /timeline cannot drift', async () => {
    const { service, queryRaw } = build();
    await service.getTimeline(5, {});
    expect(sqlOf(queryRaw).sql.trim()).toBe(
      'SELECT t."id" AS id FROM "Tweet" t WHERE t."authorId" IN (SELECT "followingId" FROM "Follow" WHERE "followerId" = ? UNION SELECT ?) ORDER BY t."createdAt" DESC, t."id" DESC LIMIT ?',
    );
  });
});

describe('TimelineService.getUserTweets', () => {
  it('looks the user up by lowercased usernameKey and selects only that author, newest first, limit+1', async () => {
    const { service, queryRaw, findMany, userFindUnique } = build();
    const page = await service.getUserTweets(5, 'BoB_02', {});
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(userFindUnique).toHaveBeenCalledWith({ where: { usernameKey: 'bob_02' }, select: { id: true } });
    const { sql, values } = sqlOf(queryRaw);
    expect(sql).toContain('WHERE t."authorId" = ?');
    expect(sql).not.toContain('Follow');
    expect(sql).toContain('ORDER BY t."createdAt" DESC, t."id" DESC LIMIT ?');
    expect(values).toEqual([9, 21]);
    expect(findMany.mock.calls[0][0].select.likes).toEqual({ where: { userId: 5 }, select: { id: true } });
  });

  it('applies the keyset cursor in the stored DateTime form', async () => {
    const { service, queryRaw } = build([row(8, 3)]);
    await service.getUserTweets(5, 'bob', { cursor: encodeCursor({ createdAt: at(3), id: 9 }), limit: '2' });
    const { sql, values } = sqlOf(queryRaw);
    expect(sql).toContain('t."createdAt" < ? OR (t."createdAt" = ? AND t."id" < ?)');
    expect(values).toEqual([9, '2026-01-01T00:00:03.000+00:00', '2026-01-01T00:00:03.000+00:00', 9, 3]);
  });

  it('returns the timeline item shape and a nextCursor when more rows exist', async () => {
    const { service } = build([row(3, 3, 4, true), row(2, 2), row(1, 1)]);
    const page = await service.getUserTweets(5, 'bob', { limit: '2' });
    expect(page.items.map((i) => [i.id, i.likesCount, i.likedByMe])).toEqual([
      [3, 4, true],
      [2, 0, false],
    ]);
    expect(Object.keys(page.items[0]).sort()).toEqual([
      'author',
      'content',
      'createdAt',
      'id',
      'imageUrl',
      'likedByMe',
      'likesCount',
    ]);
    expect(page.nextCursor).toBe(encodeCursor({ createdAt: at(2), id: 2 }));
  });

  it('unknown username -> 404 "User not found" and no tweet query', async () => {
    const { service, queryRaw, userFindUnique } = build();
    userFindUnique.mockResolvedValue(null);
    const err = await service.getUserTweets(5, 'nobody', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect((err as NotFoundException).message).toBe('User not found');
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each([['0'], ['51'], ['1.5'], [['1', '2']]])('rejects limit %j with the timeline 400 message', async (limit) => {
    const { service, queryRaw, userFindUnique } = build();
    const err = await service.getUserTweets(5, 'bob', { limit }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toBe('limit must be an integer between 1 and 50');
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each([[''], ['!!!'], [['a', 'b']]])('rejects cursor %j with 400 "Invalid cursor"', async (cursor) => {
    const { service, queryRaw } = build();
    const err = await service.getUserTweets(5, 'bob', { cursor }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toBe('Invalid cursor');
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe('TimelineService.getTimeline', () => {
  it('selects the page ids with authorId IN (followed UNION self), newest first, limit+1, all values bound', async () => {
    const { service, queryRaw, findMany } = build();
    const page = await service.getTimeline(5, {});
    expect(page).toEqual({ items: [], nextCursor: null });
    const { sql, values } = sqlOf(queryRaw);
    expect(sql).toContain('"authorId" IN (SELECT "followingId" FROM "Follow" WHERE "followerId" = ? UNION SELECT ?)');
    expect(sql).toContain('ORDER BY t."createdAt" DESC, t."id" DESC LIMIT ?');
    expect(sql).not.toContain('"createdAt" <');
    expect(values).toEqual([5, 5, 21]);
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: [] } },
      select: {
        id: true,
        content: true,
        createdAt: true,
        imageFile: true,
        author: { select: { id: true, username: true, name: true, avatarFile: true } },
        _count: { select: { likes: true } },
        likes: { where: { userId: 5 }, select: { id: true } },
      },
    });
  });

  it('applies the keyset cursor bound in the stored DateTime text form (+00:00, ms) and loads those ids', async () => {
    const { service, queryRaw, findMany } = build([row(8, 3)]);
    await service.getTimeline(5, { cursor: encodeCursor({ createdAt: at(3), id: 9 }), limit: '2' });
    const { sql, values } = sqlOf(queryRaw);
    expect(sql).toContain('t."createdAt" < ? OR (t."createdAt" = ? AND t."id" < ?)');
    expect(values).toEqual([5, 5, '2026-01-01T00:00:03.000+00:00', '2026-01-01T00:00:03.000+00:00', 9, 3]);
    expect(findMany.mock.calls[0][0].where).toEqual({ id: { in: [8] } });
  });

  it('clamps a cursor date beyond year 9999 so text order stays time order', () => {
    expect(toStoredDateTime(new Date(8.64e15))).toBe('9999-12-31T23:59:59.999+00:00');
    expect(toStoredDateTime(new Date(0))).toBe('1970-01-01T00:00:00.000+00:00');
  });

  it('clamps a cursor date before year 0 so the bound keeps the fixed-width 4-digit form', () => {
    expect(toStoredDateTime(new Date(-1e14))).toBe('0000-01-01T00:00:00.000+00:00');
    expect(toStoredDateTime(new Date(-8.64e15))).toBe('0000-01-01T00:00:00.000+00:00');
  });

  it('keeps the raw page order and drops ids deleted between the two queries', async () => {
    const { service, findMany } = build([row(3, 3), row(2, 2), row(1, 1)]);
    findMany.mockResolvedValue([row(1, 1), row(3, 3)]);
    expect((await service.getTimeline(5, {})).items.map((i) => i.id)).toEqual([3, 1]);
  });

  it('keeps a nextCursor when a page tweet is deleted between the queries but the extra row still exists', async () => {
    const { service, findMany } = build([row(3, 3), row(2, 2), row(1, 1)]);
    findMany.mockResolvedValue([row(3, 3), row(1, 1)]); // 2 was deleted; 1 is the limit+1 row
    const page = await service.getTimeline(5, { limit: '2' });
    expect(page.items.map((i) => i.id)).toEqual([3]);
    expect(page.nextCursor).toBe(encodeCursor({ createdAt: at(3), id: 3 }));
    expect(findMany.mock.calls[0][0].where).toEqual({ id: { in: [3, 2] } }); // the extra row is never hydrated
  });

  it('retries once when every tweet of the page was deleted between the queries', async () => {
    const { service, findMany, queryRaw } = build([row(3, 3), row(2, 2), row(1, 1)]);
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([row(1, 1)]);
    queryRaw.mockResolvedValueOnce([{ id: 3n }, { id: 2n }, { id: 1n }]).mockResolvedValueOnce([{ id: 1n }]);
    const page = await service.getTimeline(5, { limit: '2' });
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(page.items.map((i) => i.id)).toEqual([1]);
    expect(page.nextCursor).toBeNull();
  });

  it('keeps reading when the emptied page is emptied again, instead of reporting a false end', async () => {
    const { service, findMany, queryRaw } = build([row(3, 3), row(2, 2), row(1, 1)]);
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([row(2, 2)]);
    queryRaw
      .mockResolvedValueOnce([{ id: 3n }, { id: 2n }, { id: 1n }])
      .mockResolvedValueOnce([{ id: 3n }, { id: 2n }, { id: 1n }])
      .mockResolvedValueOnce([{ id: 2n }, { id: 1n }, { id: 0n }]);
    const page = await service.getTimeline(5, { limit: '2' });
    expect(queryRaw).toHaveBeenCalledTimes(3);
    expect(page.items.map((i) => i.id)).toEqual([2]);
    expect(page.nextCursor).toBe(encodeCursor({ createdAt: at(2), id: 2 }));
  });

  it('returns the item shape only and a nextCursor of the last returned item when more rows exist', async () => {
    const { service } = build([row(3, 3, 4, true), row(2, 2), row(1, 1)]);
    const page = await service.getTimeline(5, { limit: '2' });
    expect(page.items).toEqual([
      { id: 3, content: 't3', createdAt: at(3), imageUrl: null, author: { id: 7, username: 'Bob', name: 'Bob', avatarUrl: null }, likesCount: 4, likedByMe: true },
      { id: 2, content: 't2', createdAt: at(2), imageUrl: null, author: { id: 7, username: 'Bob', name: 'Bob', avatarUrl: null }, likesCount: 0, likedByMe: false },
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
      const { service, findMany, queryRaw } = build();
      await expect(service.getTimeline(5, { limit })).rejects.toBeInstanceOf(BadRequestException);
      expect(findMany).not.toHaveBeenCalled();
      expect(queryRaw).not.toHaveBeenCalled();
    },
  );

  it.each([[''], ['!!!'], ['abc'], [['a', 'b']]])('rejects cursor %j with 400 and never queries', async (cursor) => {
    const { service, findMany, queryRaw } = build();
    await expect(service.getTimeline(5, { cursor })).rejects.toBeInstanceOf(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });
});
