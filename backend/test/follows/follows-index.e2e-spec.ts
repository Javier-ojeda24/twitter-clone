import Database from 'better-sqlite3';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

/** Records every SQL statement the app prepares while `run` executes. */
async function captureSql(run: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  const original = Database.prototype.prepare;
  const spy = vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (this: Database.Database, sql: string) {
    seen.push(sql);
    return original.call(this, sql);
  } as typeof original);
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return seen;
}

describe('followers list query plan (e2e)', () => {
  let t: TestApp;

  const plan = async (sql: string): Promise<string[]> => {
    const [{ file }] = (await t.prisma.$queryRawUnsafe('SELECT file FROM pragma_database_list WHERE name = ?', 'main')) as {
      file: string;
    }[];
    const db = new Database(file, { readonly: true });
    try {
      const params = Array((sql.match(/\?/g) ?? []).length).fill(null);
      return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((r) => r.detail);
    } finally {
      db.close();
    }
  };

  beforeAll(async () => {
    t = await createTestApp();
    const mk = (n: string) => ({ email: `${n}@example.com`, username: n, usernameKey: n, name: n, passwordHash: 'x' });
    const popular = await t.prisma.user.create({ data: mk('popular') });
    const fans = await Promise.all(Array.from({ length: 300 }, (_, i) => t.prisma.user.create({ data: mk(`fan${i}`) })));
    const others = await Promise.all(Array.from({ length: 10 }, (_, i) => t.prisma.user.create({ data: mk(`star${i}`) })));
    const T0 = Date.UTC(2026, 11, 1);
    await t.prisma.follow.createMany({
      data: fans.flatMap((fan, i) => [
        { followerId: fan.id, followingId: popular.id, createdAt: new Date(T0 + i * 1000) },
        ...others.map((o) => ({ followerId: fan.id, followingId: o.id, createdAt: new Date(T0 + i * 1000) })),
      ]),
    });
    await t.prisma.$executeRawUnsafe('ANALYZE');
  });
  afterAll(async () => {
    await t.close();
  });

  it('followers page uses Follow(followingId, createdAt) and needs no temp b-tree sort', async () => {
    const statements = await captureSql(() =>
      request(t.app.getHttpServer()).get('/users/popular/followers').expect(200),
    );
    const followSql = statements.filter((s) => /FROM\s+(`|"|\[)?(main(`|"|\])?\.(`|"|\[)?)?Follow\b/i.test(s) && /^\s*SELECT/i.test(s));
    expect(followSql.length).toBeGreaterThan(0);
    const text = (await Promise.all(followSql.map(plan))).flat().join('\n');
    expect(text).toContain('Follow_followingId_createdAt_idx');
    expect(text).not.toContain('USE TEMP B-TREE FOR ORDER BY');
    expect(text).not.toMatch(/\bSCAN Follow\b/);
  });
});
