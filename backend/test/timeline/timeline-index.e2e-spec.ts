import Database from 'better-sqlite3';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { encodeCursor } from '../../src/follows/pagination.js';
import { createTestApp, TestApp } from '../helpers/test-app.js';

type Item = { id: number; content: string };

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

describe('GET /timeline query plan and cursor (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  let viewerId: number;
  let followedId: number;
  let cookie: string;
  const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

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
    const followed = await t.prisma.user.create({ data: mk('followed') });
    followedId = followed.id;
    const registered = await http()
      .post('/auth/register')
      .send({ email: 'real@example.com', username: 'Real_User', name: 'Real', password: 'correct-horse' })
      .expect(201);
    viewerId = (registered.body as { id: number }).id;
    const login = await http().post('/auth/login').send({ identifier: 'real_user', password: 'correct-horse' }).expect(200);
    cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    const authors = await Promise.all(
      Array.from({ length: 40 }, (_, i) => t.prisma.user.create({ data: mk(`other${i}`) })),
    );
    await t.prisma.follow.create({ data: { followerId: viewerId, followingId: followedId } });
    await t.prisma.tweet.createMany({
      data: Array.from({ length: 4000 }, (_, i) => ({
        authorId: authors[i % authors.length].id,
        content: `bulk ${i}`,
        createdAt: new Date(T0 + i * 1000),
      })),
    });
    await t.prisma.$executeRawUnsafe('ANALYZE');
  });
  afterAll(async () => {
    await t.close();
  });
  afterEach(() => vi.restoreAllMocks());

  it('page query searches Tweet by the authorId index and never scans the Tweet table', async () => {
    const statements = await captureSql(() => http().get('/timeline').set('Cookie', cookie).expect(200));
    const tweetSql = statements.filter((s) => /FROM\s+(`|"|\[)?(main(`|"|\])?\.(`|"|\[)?)?Tweet\b/i.test(s) && /^\s*SELECT/i.test(s));
    expect(tweetSql.length).toBeGreaterThan(0);
    const lines = (await Promise.all(tweetSql.map(plan))).flat();
    const text = lines.join('\n');
    expect(text).toContain('Tweet_authorId_createdAt_idx');
    expect(text).not.toMatch(/\bSCAN (t|Tweet)\b/);
  });

  describe('cursor comparison on stored DateTime', () => {
    const insert = async (content: string, ms: number) =>
      (await t.prisma.tweet.create({ data: { authorId: followedId, content, createdAt: new Date(ms) } })).id;
    const page = async (query: string) =>
      (await http().get(`/timeline${query}`).set('Cookie', cookie).expect(200)).body as {
        items: Item[];
        nextCursor: string | null;
      };
    const S = Date.UTC(2027, 0, 1, 0, 0, 10); // exact second, .000 ms

    it('orders and pages by (createdAt, id) across same-millisecond ties and second boundaries', async () => {
      await t.prisma.tweet.deleteMany();
      const a = await insert('a same ms', S);
      const b = await insert('b same ms', S);
      const c = await insert('c same ms', S);
      const before = await insert('1 ms before', S - 1);
      const after = await insert('1 ms after', S + 1);
      const late = await insert('same second .999', S + 999);
      const prevSecond = await insert('previous second', S - 1000);
      const expected = [late, after, c, b, a, before, prevSecond];

      const walked: number[] = [];
      let cursor = '';
      for (let i = 0; i < expected.length + 1; i++) {
        const res = await page(`?limit=1${cursor}`);
        walked.push(...res.items.map((x) => x.id));
        if (!res.nextCursor) break;
        cursor = `&cursor=${encodeURIComponent(res.nextCursor)}`;
      }
      expect(walked).toEqual(expected);
    });

    it('a cursor between two same-millisecond tweets returns exactly the lower ids then older tweets', async () => {
      await t.prisma.tweet.deleteMany();
      const a = await insert('a', S);
      const b = await insert('b', S);
      const c = await insert('c', S);
      const before = await insert('before', S - 1);
      await insert('after', S + 1);
      const cur = (ms: number, id: number) => encodeURIComponent(encodeCursor({ createdAt: new Date(ms), id }));
      expect((await page(`?cursor=${cur(S, b)}`)).items.map((x) => x.id)).toEqual([a, before]);
      expect((await page(`?cursor=${cur(S, c)}`)).items.map((x) => x.id)).toEqual([b, a, before]);
      expect((await page(`?cursor=${cur(S - 1, before + 1)}`)).items.map((x) => x.id)).toEqual([before]);
      expect((await page(`?cursor=${cur(S - 1, before)}`)).items).toEqual([]);
    });

    it('a cursor beyond year 9999 (still a valid cursor) behaves like "everything is older"', async () => {
      await t.prisma.tweet.deleteMany();
      const a = await insert('a', S);
      const b = await insert('b', S + 1);
      const far = encodeURIComponent(encodeCursor({ createdAt: new Date(8.64e15), id: 1 }));
      expect((await page(`?cursor=${far}`)).items.map((x) => x.id)).toEqual([b, a]);
    });
  });
});
