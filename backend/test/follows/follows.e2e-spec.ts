import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'alice@example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };
const ITEM_KEYS = ['avatarUrl', 'bio', 'followedAt', 'id', 'name', 'username'];
const PAGE_KEYS = ['items', 'nextCursor'];
const NOT_FOUND = { message: 'User not found' };
const SELF = { message: 'You cannot follow yourself' };
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const at = (n: number) => new Date(T0 + n * 60_000);
type Item = { id: number; username: string };

describe('follows endpoints (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const authed = (req: request.Test, cookie?: string) => (cookie ? req.set('Cookie', cookie) : req);
  const follow = (name: string, cookie?: string) => authed(http().post(`/users/${name}/follow`), cookie);
  const unfollow = (name: string, cookie?: string) => authed(http().delete(`/users/${name}/follow`), cookie);
  const list = (name: string, kind: 'followers' | 'following', query = '') =>
    http().get(`/users/${name}/${kind}${query}`);
  const ids = (res: request.Response) => (res.body.items as Item[]).map((i) => i.id);
  const next = (res: request.Response) => encodeURIComponent(res.body.nextCursor as string);
  const rows = () => t.prisma.follow.findMany({ orderBy: { id: 'asc' } });
  const pairs = async () => (await rows()).map((r) => [r.followerId, r.followingId]);
  const mkUser = (n: string, extra: Record<string, unknown> = {}) =>
    t.prisma.user.create({
      data: { email: `${n}@example.com`, username: n, usernameKey: n.toLowerCase(), name: `Name ${n}`, passwordHash: 'x', ...extra },
    });
  const link = (followerId: number, followingId: number, createdAt: Date) =>
    t.prisma.follow.create({ data: { followerId, followingId, createdAt } });

  let aliceId: number;
  let bobId: number;
  let aliceCookie: string;
  let bobCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.follow.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).id;
    bobId = (await register(bob)).id;
    aliceCookie = await cookieFor('alice_01', alice.password);
    bobCookie = await cookieFor('bob_02', bob.password);
  });

  describe('POST /users/:username/follow', () => {
    it.each(['Bob_02', 'bob_02', 'BOB_02'])('204 no body and creates exactly one row (target %s)', async (name) => {
      const res = await follow(name, aliceCookie);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await rows()).toEqual([expect.objectContaining({ followerId: aliceId, followingId: bobId })]);
    });

    it('is idempotent: following twice stays 204 and keeps one unchanged row', async () => {
      await follow('bob_02', aliceCookie).expect(204);
      const [first] = await rows();
      const res = await follow('bob_02', aliceCookie);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await rows()).toEqual([first]);
    });

    it('is one-directional: the reverse follow is a separate row', async () => {
      await follow('bob_02', aliceCookie).expect(204);
      await follow('alice_01', bobCookie).expect(204);
      expect(await pairs()).toEqual([
        [aliceId, bobId],
        [bobId, aliceId],
      ]);
    });

    it('two concurrent follows: both 204 and exactly one row', async () => {
      const results = await Promise.all([follow('bob_02', aliceCookie), follow('bob_02', aliceCookie)]);
      expect(results.map((r) => r.status)).toEqual([204, 204]);
      expect(await rows()).toHaveLength(1);
    });

    it.each(['Alice_01', 'alice_01', 'ALICE_01'])('400 when following yourself (%s) and no row', async (name) => {
      const res = await follow(name, aliceCookie);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ ...SELF, statusCode: 400 });
      expect(await rows()).toEqual([]);
    });

    it('404 for an unknown user and no row', async () => {
      const res = await follow('ghost', aliceCookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ ...NOT_FOUND, statusCode: 404 });
      expect(await rows()).toEqual([]);
    });

    it.each([
      ['without cookie', undefined],
      ['with garbage cookie', 'sid=garbage'],
    ])('401 %s and no row', async (_l, cookie) => {
      const res = await follow('bob_02', cookie);
      expect(res.status).toBe(401);
      expect(res.body.statusCode).toBe(401);
      expect(await rows()).toEqual([]);
    });

    it('401 after logout and no row', async () => {
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await follow('bob_02', aliceCookie)).status).toBe(401);
      expect(await rows()).toEqual([]);
    });
  });

  describe('DELETE /users/:username/follow', () => {
    it.each(['Bob_02', 'BOB_02'])('204 and removes only that row (target %s)', async (name) => {
      const carol = await mkUser('carol');
      await link(aliceId, bobId, at(1));
      await link(aliceId, carol.id, at(2));
      await link(bobId, aliceId, at(3));

      const res = await unfollow(name, aliceCookie);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await pairs()).toEqual([
        [aliceId, carol.id],
        [bobId, aliceId],
      ]);
    });

    it('is idempotent when not following: 204 and rows unchanged', async () => {
      await link(bobId, aliceId, at(1));
      const before = await rows();
      const res = await unfollow('bob_02', aliceCookie);
      expect(res.status).toBe(204);
      expect(await rows()).toEqual(before);
    });

    it('can follow again after unfollowing', async () => {
      await follow('bob_02', aliceCookie).expect(204);
      await unfollow('bob_02', aliceCookie).expect(204);
      expect(await rows()).toEqual([]);
      await follow('bob_02', aliceCookie).expect(204);
      expect(await rows()).toHaveLength(1);
    });

    it('400 for own username (case-insensitive), rows unchanged', async () => {
      await link(bobId, aliceId, at(1));
      const before = await rows();
      for (const name of ['alice_01', 'ALICE_01']) {
        const res = await unfollow(name, aliceCookie);
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject(SELF);
      }
      expect(await rows()).toEqual(before);
    });

    it('404 for an unknown user, rows unchanged', async () => {
      await link(aliceId, bobId, at(1));
      const before = await rows();
      const res = await unfollow('ghost', aliceCookie);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ ...NOT_FOUND, statusCode: 404 });
      expect(await rows()).toEqual(before);
    });

    it.each([
      ['without cookie', undefined],
      ['with garbage cookie', 'sid=garbage'],
    ])('401 %s and row kept', async (_l, cookie) => {
      await link(aliceId, bobId, at(1));
      const before = await rows();
      expect((await unfollow('bob_02', cookie)).status).toBe(401);
      expect(await rows()).toEqual(before);
    });

    it('401 after logout and row kept', async () => {
      await link(aliceId, bobId, at(1));
      const before = await rows();
      await http().post('/auth/logout').set('Cookie', aliceCookie).expect(204);
      expect((await unfollow('bob_02', aliceCookie)).status).toBe(401);
      expect(await rows()).toEqual(before);
    });
  });

  describe.each(['followers', 'following'] as const)('GET /users/:username/%s', (kind) => {
    // The list owner is bob; the other users are the listed ones.
    const link2 = (owner: number, other: number, createdAt: Date) =>
      kind === 'followers' ? link(other, owner, createdAt) : link(owner, other, createdAt);

    const seed = async (n: number) => {
      const out: number[] = [];
      for (let i = 1; i <= n; i++) {
        const u = await mkUser(`u${i}`, { bio: `bio ${i}` });
        await link2(bobId, u.id, at(i));
        out.push(u.id);
      }
      return out; // out[i-1] was followed at(i); the newest is the last
    };

    it('200 empty page for a user without follows, public (no cookie)', async () => {
      const res = await list('bob_02', kind);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [], nextCursor: null });
    });

    it('lists items with exact keys, bio/name, ISO followedAt and no private data', async () => {
      const [id1] = await seed(1);
      const res = await list('BOB_02', kind);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body as object).sort()).toEqual(PAGE_KEYS);
      expect(res.body.items).toHaveLength(1);
      const item = res.body.items[0] as Record<string, unknown>;
      expect(Object.keys(item).sort()).toEqual(ITEM_KEYS);
      expect(item).toEqual({
        id: id1,
        username: 'u1',
        name: 'Name u1',
        bio: 'bio 1',
        avatarUrl: null,
        followedAt: at(1).toISOString(),
      });
      const text = res.text.toLowerCase();
      for (const forbidden of ['email', 'passwordhash', 'usernamekey', '@example.com']) {
        expect(text).not.toContain(forbidden);
      }
      expect(res.body.nextCursor).toBeNull();
    });

    it('same body with a session cookie', async () => {
      await seed(2);
      const anon = await list('bob_02', kind);
      const withCookie = await list('bob_02', kind).set('Cookie', aliceCookie);
      expect(withCookie.status).toBe(200);
      expect(withCookie.body).toEqual(anon.body);
    });

    it('orders by follow date descending, not by user id', async () => {
      const all = await seed(3);
      // u1 (lowest user id) becomes the most recent follow
      await t.prisma.follow.updateMany({
        where: kind === 'followers' ? { followerId: all[0] } : { followingId: all[0] },
        data: { createdAt: at(99) },
      });
      expect(ids(await list('bob_02', kind))).toEqual([all[0], all[2], all[1]]);
    });

    it('ties on follow date are broken by follow id descending, also across pages', async () => {
      const a = await mkUser('tie_a');
      const b = await mkUser('tie_b');
      const c = await mkUser('tie_c');
      await link2(bobId, a.id, at(5));
      await link2(bobId, b.id, at(5));
      await link2(bobId, c.id, at(5));
      expect(ids(await list('bob_02', kind))).toEqual([c.id, b.id, a.id]);
      const p1 = await list('bob_02', kind, '?limit=1');
      const p2 = await list('bob_02', kind, `?limit=1&cursor=${next(p1)}`);
      const p3 = await list('bob_02', kind, `?limit=1&cursor=${next(p2)}`);
      expect([ids(p1)[0], ids(p2)[0], ids(p3)[0]]).toEqual([c.id, b.id, a.id]);
      expect(p3.body.nextCursor).toBeNull();
    });

    it('walks 3 pages (2,2,1) with no duplicates or omissions and null cursor at the end', async () => {
      const expected = [...(await seed(5))].reverse();
      const p1 = await list('bob_02', kind, '?limit=2');
      expect(p1.status).toBe(200);
      expect(ids(p1)).toEqual(expected.slice(0, 2));
      expect(typeof p1.body.nextCursor).toBe('string');
      const p2 = await list('bob_02', kind, `?limit=2&cursor=${next(p1)}`);
      expect(ids(p2)).toEqual(expected.slice(2, 4));
      expect(typeof p2.body.nextCursor).toBe('string');
      const p3 = await list('bob_02', kind, `?limit=2&cursor=${next(p2)}`);
      expect(ids(p3)).toEqual(expected.slice(4));
      expect(p3.body.nextCursor).toBeNull();
    });

    it('a page that exactly empties the list has nextCursor null; one short of it has a cursor', async () => {
      await seed(4);
      const full = await list('bob_02', kind, '?limit=4');
      expect(full.body.items).toHaveLength(4);
      expect(full.body.nextCursor).toBeNull();
      const short = await list('bob_02', kind, '?limit=3');
      expect(short.body.items).toHaveLength(3);
      expect(typeof short.body.nextCursor).toBe('string');
    });

    it('limit default is 20 and max 50', async () => {
      await seed(51);
      const def = await list('bob_02', kind);
      expect(def.body.items).toHaveLength(20);
      expect(typeof def.body.nextCursor).toBe('string');
      const max = await list('bob_02', kind, '?limit=50');
      expect(max.status).toBe(200);
      expect(max.body.items).toHaveLength(50);
      expect(typeof max.body.nextCursor).toBe('string');
      const one = await list('bob_02', kind, '?limit=1');
      expect(one.body.items).toHaveLength(1);
    });

    it('pagination is stable when follows are inserted between pages', async () => {
      const expected = [...(await seed(4))].reverse();
      const p1 = await list('bob_02', kind, '?limit=2');
      const fresh = await mkUser('fresh');
      await link2(bobId, fresh.id, at(500));
      const p2 = await list('bob_02', kind, `?limit=2&cursor=${next(p1)}`);
      expect([...ids(p1), ...ids(p2)]).toEqual(expected);
      expect(p2.body.nextCursor).toBeNull();
      expect(ids(await list('bob_02', kind, '?limit=1'))).toEqual([fresh.id]);
    });

    it.each(['5abc', '0', '-1', '1.5', '51', '', 'abc', '1e1', '0x10', '05', '%205'])(
      '400 for limit=%j',
      async (limit) => {
        await seed(2);
        const res = await list('bob_02', kind, `?limit=${limit}`);
        expect(res.status).toBe(400);
        expect(res.body.statusCode).toBe(400);
      },
    );

    it('400 for a repeated limit or cursor', async () => {
      expect((await list('bob_02', kind, '?limit=1&limit=2')).status).toBe(400);
      expect((await list('bob_02', kind, '?cursor=a&cursor=b')).status).toBe(400);
    });

    it.each(['garbage', '!!!', 'AAAA', '', 'MTIzLjQ1Ng-'])('400 for invalid cursor %j', async (cursor) => {
      await seed(2);
      const res = await list('bob_02', kind, `?cursor=${cursor}`);
      expect(res.status).toBe(400);
      expect(res.body.statusCode).toBe(400);
    });

    it.each([8.64e15, 8.64e15 - 1, 253402300800000, 253402300799999])(
      'a well-formed cursor at the extreme date %d never yields a 5xx',
      async (ms) => {
        await seed(2);
        const cursor = Buffer.from(`${ms}.1`).toString('base64url');
        const res = await list('bob_02', kind, `?cursor=${cursor}`);
        expect(res.status).toBeLessThan(500);
      },
    );

    it('404 for an unknown user', async () => {
      const res = await list('ghost', kind);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ ...NOT_FOUND, statusCode: 404 });
    });
  });

  describe('followers and following of the same user (N following, M followers)', () => {
    it('keep the lists and the profile counts consistent with the rows', async () => {
      const x = await mkUser('x1');
      const y = await mkUser('y1');
      const z = await mkUser('z1');
      // bob follows x, y, z (N=3); bob is followed by alice and x (M=2)
      await link(bobId, x.id, at(1));
      await link(bobId, y.id, at(2));
      await link(bobId, z.id, at(3));
      await link(aliceId, bobId, at(4));
      await link(x.id, bobId, at(5));

      const following = await list('bob_02', 'following');
      const followers = await list('bob_02', 'followers');
      expect((following.body.items as Item[]).map((i) => i.username)).toEqual(['z1', 'y1', 'x1']);
      expect((followers.body.items as Item[]).map((i) => i.username)).toEqual(['x1', 'Alice_01']);

      const profile = await http().get('/users/bob_02');
      expect(profile.body.followingCount).toBe(3);
      expect(profile.body.followersCount).toBe(2);
      expect(profile.body.followingCount).toBe(await t.prisma.follow.count({ where: { followerId: bobId } }));
      expect(profile.body.followersCount).toBe(await t.prisma.follow.count({ where: { followingId: bobId } }));
    });

    it('follow/unfollow through the API moves the counts and lists', async () => {
      await follow('bob_02', aliceCookie).expect(204);
      let bobProfile = (await http().get('/users/bob_02')).body;
      let aliceProfile = (await http().get('/users/alice_01')).body;
      expect([bobProfile.followersCount, bobProfile.followingCount]).toEqual([1, 0]);
      expect([aliceProfile.followersCount, aliceProfile.followingCount]).toEqual([0, 1]);
      expect(ids(await list('bob_02', 'followers'))).toEqual([aliceId]);
      expect(ids(await list('alice_01', 'following'))).toEqual([bobId]);

      await unfollow('bob_02', aliceCookie).expect(204);
      bobProfile = (await http().get('/users/bob_02')).body;
      aliceProfile = (await http().get('/users/alice_01')).body;
      expect([bobProfile.followersCount, bobProfile.followingCount]).toEqual([0, 0]);
      expect([aliceProfile.followersCount, aliceProfile.followingCount]).toEqual([0, 0]);
      expect((await list('bob_02', 'followers')).body.items).toEqual([]);
    });
  });

  describe('deleting a user', () => {
    it("cascades its follow rows (both directions) and updates the others' counts", async () => {
      const carol = await mkUser('carol');
      await link(aliceId, bobId, at(1));
      await link(bobId, aliceId, at(2));
      await link(carol.id, bobId, at(3));
      await link(bobId, carol.id, at(4));
      await link(aliceId, carol.id, at(5));

      await t.prisma.user.delete({ where: { id: bobId } });

      expect(await pairs()).toEqual([[aliceId, carol.id]]);
      const aliceProfile = (await http().get('/users/alice_01')).body;
      expect([aliceProfile.followersCount, aliceProfile.followingCount]).toEqual([0, 1]);
      const carolProfile = (await http().get('/users/carol')).body;
      expect([carolProfile.followersCount, carolProfile.followingCount]).toEqual([1, 0]);
      expect((await list('bob_02', 'followers')).status).toBe(404);
      expect(ids(await list('alice_01', 'following'))).toEqual([carol.id]);
    });
  });

  describe('routing', () => {
    it('does not shadow GET /users/:username or PATCH /users/me', async () => {
      expect((await http().get('/users/bob_02')).status).toBe(200);
      const res = await http().patch('/users/me').set('Cookie', aliceCookie).send({ name: 'Alice 2' });
      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Alice 2');
    });

    it("'me' is just an unknown username on the follow routes", async () => {
      expect((await follow('me', aliceCookie)).status).toBe(404);
      expect((await list('me', 'followers')).status).toBe(404);
      expect(await rows()).toEqual([]);
    });
  });
});
