import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const KEYS = ['avatarUrl', 'bio', 'id', 'name', 'username'];
const BS = String.fromCharCode(92);
const EMOJI = String.fromCodePoint(0x1f600);
const BAD_LIMIT = { message: 'limit must be an integer between 1 and 50' };
type Item = { id: number; username: string; name: string; bio: string };

describe('GET /search/users (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const search = (qs: string) => http().get('/search/users' + qs);
  const q = (value: string, extra = '') => search('?q=' + encodeURIComponent(value) + extra);
  const mkUser = (username: string, name = 'Someone', bio = '') =>
    t.prisma.user.create({
      data: {
        email: username.toLowerCase() + '@example.com',
        username,
        usernameKey: username.toLowerCase(),
        name,
        bio,
        passwordHash: 'secret-hash',
      },
    });
  const names = (res: request.Response) => (res.body.items as Item[]).map((i) => i.username);

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.follow.deleteMany();
    await t.prisma.tweet.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
  });

  describe('matching', () => {
    it('matches by username and returns exactly {id,username,name,bio}', async () => {
      const u = await mkUser('Alice_01', 'Alice Liddell', 'hello');
      await mkUser('bob_02', 'Bob');
      const res = await q('alice').expect(200);
      expect(Object.keys(res.body)).toEqual(['items']);
      expect(res.body.items).toEqual([{ id: u.id, username: 'Alice_01', name: 'Alice Liddell', bio: 'hello', avatarUrl: null }]);
      expect(Object.keys(res.body.items[0]).sort()).toEqual(KEYS);
      expect(JSON.stringify(res.body)).not.toMatch(/email|passwordHash|usernameKey|secret-hash|example\.com/);
    });

    it('matches by display name', async () => {
      await mkUser('zed', 'Margaret Hamilton');
      await mkUser('other', 'Nobody');
      expect(names(await q('garet').expect(200))).toEqual(['zed']);
    });

    it('is case-insensitive in both directions', async () => {
      await mkUser('Alice_01', 'Alice Liddell');
      expect(names(await q('ALICE').expect(200))).toEqual(['Alice_01']);
      expect(names(await q('liddell').expect(200))).toEqual(['Alice_01']);
      expect(names(await q('LIDDELL').expect(200))).toEqual(['Alice_01']);
    });

    it('matches a substring in the middle and the suffix', async () => {
      await mkUser('the_real_bob');
      expect(names(await q('real').expect(200))).toEqual(['the_real_bob']);
      expect(names(await q('bob').expect(200))).toEqual(['the_real_bob']);
    });

    it('trims q before matching', async () => {
      await mkUser('alice');
      expect(names(await search('?q=%20%20ali%20%20').expect(200))).toEqual(['alice']);
    });

    it('includes the viewer own account (with or without cookie)', async () => {
      await http()
        .post('/auth/register')
        .send({ email: 'me@example.com', username: 'MeMyself', name: 'Me', password: 'correct-horse' })
        .expect(201);
      const login = await http().post('/auth/login').send({ identifier: 'memyself', password: 'correct-horse' });
      const cookie = (login.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
      expect(names(await q('memy').set('Cookie', cookie).expect(200))).toEqual(['MeMyself']);
      expect(names(await q('memy').expect(200))).toEqual(['MeMyself']);
    });

    it('returns {items: []} (200) when nothing matches', async () => {
      await mkUser('alice');
      const res = await q('nomatch').expect(200);
      expect(res.body).toEqual({ items: [] });
    });
  });

  describe('ordering', () => {
    it('puts username-prefix matches first, then the rest, each ascending by username', async () => {
      await mkUser('zoe_ann'); // contains only
      await mkUser('annie'); // prefix
      await mkUser('xx', 'Joanna'); // name contains only
      await mkUser('Ann'); // prefix (exact)
      await mkUser('bann'); // contains only
      await mkUser('ann_z'); // prefix
      const res = await q('ann').expect(200);
      expect(names(res)).toEqual(['Ann', 'ann_z', 'annie', 'bann', 'xx', 'zoe_ann']);
    });

    it('prefix rank is by username, not by name (name starting with q is not a prefix match)', async () => {
      await mkUser('aaa', 'zed');
      await mkUser('zed1');
      await mkUser('bbb', 'zed again');
      expect(names(await q('zed').expect(200))).toEqual(['zed1', 'aaa', 'bbb']);
    });

    it('orders case-insensitively by username ascending', async () => {
      await mkUser('Bx');
      await mkUser('ax');
      await mkUser('Cx');
      expect(names(await q('x').expect(200))).toEqual(['ax', 'Bx', 'Cx']);
    });

    it('applies the limit after ordering (page is the best N, not the first N inserted)', async () => {
      await mkUser('z_foo');
      await mkUser('m_foo');
      await mkUser('foo2');
      await mkUser('foo1');
      expect(names(await q('foo', '&limit=2').expect(200))).toEqual(['foo1', 'foo2']);
      expect(names(await q('foo', '&limit=3').expect(200))).toEqual(['foo1', 'foo2', 'm_foo']);
    });

    it('is deterministic across repeated calls', async () => {
      for (const n of ['k3', 'k1', 'k2']) {
        await mkUser(n);
      }
      const a = names(await q('k').expect(200));
      const b = names(await q('k').expect(200));
      expect(a).toEqual(['k1', 'k2', 'k3']);
      expect(b).toEqual(a);
    });
  });

  describe('limit', () => {
    beforeEach(async () => {
      for (let i = 0; i < 55; i++) {
        await mkUser('user' + String(i).padStart(2, '0'));
      }
    });

    it('defaults to 20', async () => {
      expect((await q('user').expect(200)).body.items).toHaveLength(20);
    });
    it('accepts 1, 20 and 50', async () => {
      expect((await q('user', '&limit=1').expect(200)).body.items).toHaveLength(1);
      expect((await q('user', '&limit=20').expect(200)).body.items).toHaveLength(20);
      expect((await q('user', '&limit=50').expect(200)).body.items).toHaveLength(50);
    });
    it.each(['0', '-1', '1.5', '51', '5abc', '', '05', '1e1', '+5', '0x10', '%205'])('400 for limit=%j', async (limit) => {
      const res = await q('user', '&limit=' + limit).expect(400);
      expect(res.body.message).toBe(BAD_LIMIT.message);
    });
    it('400 for repeated limit', async () => {
      await q('user', '&limit=1&limit=2').expect(400);
    });
    it('bracket forms are separate (ignored) keys with the default parser: limit[]=1 -> default limit', async () => {
      expect((await q('user', '&limit[]=1').expect(200)).body.items).toHaveLength(20);
      expect((await q('user', '&limit[a]=1').expect(200)).body.items).toHaveLength(20);
    });
  });

  describe('q validation', () => {
    it.each([
      ['missing', ''],
      ['empty', '?q='],
      ['blank', '?q=%20%20'],
      ['whitespace only (tab/newline)', '?q=%09%0A'],
      ['repeated', '?q=a&q=b'],
      ['array', '?q[]=a'],
      ['array of two', '?q[]=a&q[]=b'],
      ['nested object', '?q[x]=a'],
    ])('400 for %s', async (_l, qs) => {
      const res = await search(qs).expect(400);
      expect(res.body.statusCode).toBe(400);
    });

    it('400 for 51 characters, 200 for 50', async () => {
      await q('a'.repeat(51)).expect(400);
      await q('a'.repeat(50)).expect(200);
    });

    it('counts code points: 50 emoji ok, 51 emoji -> 400', async () => {
      await q(EMOJI.repeat(50)).expect(200);
      await q(EMOJI.repeat(51)).expect(400);
    });

    it('can match an emoji in a name', async () => {
      await mkUser('party', 'Party ' + EMOJI);
      expect(names(await q(EMOJI).expect(200))).toEqual(['party']);
    });
  });

  describe('LIKE wildcards are literal', () => {
    beforeEach(async () => {
      await mkUser('plain');
      await mkUser('has_under', 'Under');
      await mkUser('hasXunder');
      await mkUser('pct', '100% real');
      await mkUser('aXb');
      await mkUser('slash', 'back' + BS + 'slash');
    });

    it("q='%' matches only names containing a literal %", async () => {
      expect(names(await q('%').expect(200))).toEqual(['pct']);
    });
    it("q='_' matches only literal underscores (not any character)", async () => {
      expect(names(await q('_').expect(200))).toEqual(['has_under']);
    });
    it("q='s_u' matches the literal underscore only (not 'sXu')", async () => {
      await mkUser('sXu');
      expect(names(await q('s_u').expect(200))).toEqual(['has_under']);
      expect(names(await q('sxu').expect(200))).toEqual(['sXu', 'hasXunder']);
    });
    it("q='a%b' does not behave as a wildcard", async () => {
      expect(names(await q('a%b').expect(200))).toEqual([]);
      await mkUser('a%b');
      expect(names(await q('a%b').expect(200))).toEqual(['a%b']);
    });
    it('q=backslash matches only literal backslashes', async () => {
      expect(names(await q(BS).expect(200))).toEqual(['slash']);
      expect(names(await q('back' + BS + 'slash').expect(200))).toEqual(['slash']);
      expect(names(await q(BS + '%').expect(200))).toEqual([]);
    });
    it('a username prefix of % or _ is ranked as a prefix', async () => {
      await mkUser('_lead');
      await mkUser('a_lead');
      expect(names(await q('_').expect(200))).toEqual(['_lead', 'a_lead', 'has_under']);
    });
  });

  describe('hostile and odd input', () => {
    it.each(["' OR 1=1--", '");DROP TABLE User;--', "'; DELETE FROM User; --", '" OR ""="', '\\', '%27'])(
      'q=%j returns 200 [] and leaves the tables intact',
      async (evil) => {
        await mkUser('alice');
        await mkUser('bob');
        const res = await q(evil).expect(200);
        expect(res.body).toEqual({ items: [] });
        expect(await t.prisma.user.count()).toBe(2);
        expect(names(await q('alice').expect(200))).toEqual(['alice']);
      },
    );

    it('never 5xx for unicode, NUL, control characters, lone surrogates and long input', async () => {
      await mkUser('alice');
      const inputs = [
        'Ünïcödé',
        '日本語',
        '\u0000',
        'a\u0000b',
        '\u202e\u200b',
        'e\u0301',
        'x'.repeat(5000),
        EMOJI.repeat(1000),
      ];
      for (const input of inputs) {
        const res = await q(input);
        expect(res.status).toBeLessThan(500);
      }
      await search('?q=%ZZ').expect((r) => expect(r.status).toBeLessThan(500));
      await search('?q=%ED%A0%80').expect((r) => expect(r.status).toBeLessThan(500));
      await search('?q=%E0%A4%A').expect((r) => expect(r.status).toBeLessThan(500));
      await http().get('/search/users?q=' + 'a'.repeat(20000)).expect((r) => expect(r.status).toBeLessThan(500));
    });

    it('accent behavior (known limitation): SQLite folds ASCII case only', async () => {
      await mkUser('angel', String.fromCodePoint(0xc1) + 'ngel Garc' + String.fromCodePoint(0xcd) + 'a');
      const upper = String.fromCodePoint(0xc1) + 'ngel';
      const lower = String.fromCodePoint(0xe1) + 'ngel';
      expect(names(await q(upper).expect(200))).toEqual(['angel']);
      expect(names(await q(upper.replace('ngel', 'NGEL')).expect(200))).toEqual(['angel']);
      expect(names(await q(lower).expect(200))).toEqual([]);
    });
  });

  describe('public access and routing', () => {
    it('works without a cookie and a garbage cookie does not 401', async () => {
      await mkUser('alice');
      await q('ali').expect(200);
      const res = await q('ali').set('Cookie', 'sid=garbage-token').expect(200);
      expect(names(res)).toEqual(['alice']);
    });

    it('does not shadow GET /users/:username (a user named "search" still resolves)', async () => {
      const u = await mkUser('search', 'Search Person');
      const profile = await http().get('/users/search').expect(200);
      expect(profile.body.id).toBe(u.id);
      expect(profile.body.username).toBe('search');
      expect(names(await q('search').expect(200))).toEqual(['search']);
    });

    it('only supports GET', async () => {
      await http().post('/search/users?q=a').expect(404);
    });
  });
});
