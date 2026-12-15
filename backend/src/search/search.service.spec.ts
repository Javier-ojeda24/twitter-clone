import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { SearchService } from './search.service.js';

const EMOJI = String.fromCodePoint(0x1f600);

function build(rows: unknown[] = []) {
  const queryRaw = vi.fn().mockResolvedValue(rows);
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  return { service: new SearchService(prisma), queryRaw };
}

/** Values bound to the tagged template: [contains, contains, prefix, limit]. */
const bound = (queryRaw: ReturnType<typeof vi.fn>) => (queryRaw.mock.calls[0] as unknown[]).slice(1);

describe('SearchService.searchUsers', () => {
  let ctx: ReturnType<typeof build>;
  beforeEach(() => {
    ctx = build();
  });

  it('returns {items: []} when nothing matches', async () => {
    await expect(ctx.service.searchUsers({ q: 'zzz' })).resolves.toEqual({ items: [] });
  });

  it('maps rows to exactly {id,username,name,bio,avatarUrl}, dropping every other column', async () => {
    const svc = build([
      { id: 3, username: 'Ann', name: 'Ann A', bio: 'hi', avatarFile: null, email: 'a@b.c', passwordHash: 'h', usernameKey: 'ann' },
    ]);
    const res = await svc.service.searchUsers({ q: 'ann' });
    expect(res).toEqual({ items: [{ id: 3, username: 'Ann', name: 'Ann A', bio: 'hi', avatarUrl: null }] });
    expect(Object.keys(res.items[0]!).sort()).toEqual(['avatarUrl', 'bio', 'id', 'name', 'username']);
  });

  it('binds user input as parameters (never inlined in the SQL text)', async () => {
    const evil = "' OR 1=1--";
    await ctx.service.searchUsers({ q: evil });
    const strings = (ctx.queryRaw.mock.calls[0] as unknown[][])[0]!.join('?');
    expect(strings).not.toContain('OR 1=1');
    expect(bound(ctx.queryRaw)).toContain('%' + evil + '%');
  });

  it('trims q and lowercases the prefix pattern; contains pattern keeps the text', async () => {
    await ctx.service.searchUsers({ q: '  AbC  ' });
    expect(bound(ctx.queryRaw)).toEqual(['%AbC%', '%AbC%', 'abc%', 20]);
  });

  const BS = String.fromCharCode(92);
  it.each([
    ['%', '%' + BS + '%%', BS + '%%'],
    ['_', '%' + BS + '_%', BS + '_%'],
    ['a%b', '%a' + BS + '%b%', 'a' + BS + '%b%'],
    [BS, '%' + BS + BS + '%', BS + BS + '%'],
    ['100%_' + BS, '%100' + BS + '%' + BS + '_' + BS + BS + '%', '100' + BS + '%' + BS + '_' + BS + BS + '%'],
  ])('escapes LIKE wildcards and the escape character in %j', async (q, contains, prefix) => {
    await ctx.service.searchUsers({ q });
    expect(bound(ctx.queryRaw)).toEqual([contains, contains, prefix, 20]);
  });

  it('uses the default limit 20 and passes limit after validation', async () => {
    await ctx.service.searchUsers({ q: 'a', limit: '1' });
    expect(bound(ctx.queryRaw).at(-1)).toBe(1);
    ctx.queryRaw.mockClear();
    await ctx.service.searchUsers({ q: 'a', limit: '50' });
    expect(bound(ctx.queryRaw).at(-1)).toBe(50);
  });

  it('accepts 50 code points (also emoji) and rejects 51', async () => {
    await expect(ctx.service.searchUsers({ q: 'a'.repeat(50) })).resolves.toEqual({ items: [] });
    await expect(ctx.service.searchUsers({ q: EMOJI.repeat(50) })).resolves.toEqual({ items: [] });
    await expect(ctx.service.searchUsers({ q: 'a'.repeat(51) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(ctx.service.searchUsers({ q: EMOJI.repeat(51) })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.queryRaw).toHaveBeenCalledTimes(2);
  });

  it('counts the trimmed value (50 chars plus outer spaces is ok)', async () => {
    await expect(ctx.service.searchUsers({ q: ' ' + 'a'.repeat(50) + ' ' })).resolves.toEqual({ items: [] });
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['tabs/newlines', '\t\n '],
    ['array', ['a', 'b']],
    ['array of one', ['a']],
    ['object', { a: 'b' }],
    ['number', 5],
    ['null', null],
  ])('400 for q %s without touching the database', async (_label, q) => {
    await expect(ctx.service.searchUsers({ q })).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.queryRaw).not.toHaveBeenCalled();
  });

  it.each([['0'], ['-1'], ['1.5'], ['51'], ['5abc'], [''], [['1', '2']], [5], ['05']])(
    '400 for limit %j without touching the database',
    async (limit) => {
      await expect(ctx.service.searchUsers({ q: 'a', limit })).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.queryRaw).not.toHaveBeenCalled();
    },
  );
});
