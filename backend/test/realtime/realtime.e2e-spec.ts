import type { AddressInfo } from 'node:net';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const mkUser = (n: string) => ({
  email: `${n}@example.com`,
  username: `${n}_01`,
  name: n.toUpperCase(),
  password: `${n}-password-1`,
});
const alice = mkUser('alice');
const bob = mkUser('bob'); // follows alice
const carol = mkUser('carol'); // stranger

interface Frame {
  type: string;
  data: Record<string, unknown>;
}

/** A ws client that records frames and its close code. */
class Client {
  frames: Frame[] = [];
  closeCode: number | null = null;
  constructor(readonly ws: WebSocket) {
    ws.on('message', (raw: Buffer) => this.frames.push(JSON.parse(raw.toString()) as Frame));
    ws.on('close', (code: number) => {
      this.closeCode = code;
    });
    ws.on('error', () => undefined);
  }
  async waitFrames(n: number): Promise<Frame[]> {
    await vi.waitFor(() => expect(this.frames.length).toBeGreaterThanOrEqual(n), { timeout: 3000 });
    return this.frames;
  }
  async waitClose(): Promise<number> {
    await vi.waitFor(() => expect(this.closeCode).not.toBeNull(), { timeout: 4000 });
    return this.closeCode as number;
  }
}

describe('realtime WebSocket (e2e)', () => {
  let t: TestApp;
  let wsBase: string;
  const http = () => request(t.app.getHttpServer());
  const open: WebSocket[] = [];

  const register = async (u: ReturnType<typeof mkUser>) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (u: ReturnType<typeof mkUser>) => {
    const res = await http().post('/auth/login').send({ identifier: u.username, password: u.password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  /** Resolves with the HTTP status of a refused upgrade, or 101 with the connected client. */
  const attempt = (headers: Record<string, string>) =>
    new Promise<{ status: number; client?: Client }>((resolve) => {
      const ws = new WebSocket(`${wsBase}/ws`, { headers });
      open.push(ws);
      ws.once('unexpected-response', (_req, res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      });
      ws.once('open', () => resolve({ status: 101, client: new Client(ws) }));
      ws.on('error', () => undefined);
    });
  const connect = async (cookie: string, extra: Record<string, string> = {}): Promise<Client> => {
    const { status, client } = await attempt({ Cookie: cookie, ...extra });
    expect(status).toBe(101);
    return client as Client;
  };
  const authed = (req: request.Test, cookie: string) => req.set('Cookie', cookie);
  const create = async (cookie: string, content: string) =>
    (await authed(http().post('/tweets'), cookie).send({ content }).expect(201)).body as { id: number };

  let aliceId: number;
  let aliceCookie: string;
  let bobCookie: string;
  let carolCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    const { port } = t.app.getHttpServer().address() as AddressInfo;
    wsBase = `ws://127.0.0.1:${port}`;
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    delete process.env.WS_ALLOWED_ORIGINS;
    await t.prisma.like.deleteMany();
    await t.prisma.tweet.deleteMany();
    await t.prisma.follow.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    aliceId = (await register(alice)).id;
    const bobId = (await register(bob)).id;
    await register(carol);
    aliceCookie = await cookieFor(alice);
    bobCookie = await cookieFor(bob);
    carolCookie = await cookieFor(carol);
    await t.prisma.follow.create({ data: { followerId: bobId, followingId: aliceId } });
  });
  afterEach(() => {
    for (const ws of open.splice(0)) ws.terminate();
    delete process.env.WS_ALLOWED_ORIGINS;
  });

  describe('handshake', () => {
    it('refuses with 401 and opens no socket without a cookie, with a bad cookie or with an expired session', async () => {
      expect((await attempt({})).status).toBe(401);
      expect((await attempt({ Cookie: 'sid=not-a-real-token' })).status).toBe(401);
      expect((await attempt({ Cookie: 'other=1' })).status).toBe(401);

      await t.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await attempt({ Cookie: aliceCookie })).status).toBe(401);
    });

    it('accepts a valid session and a missing Origin', async () => {
      const client = await connect(aliceCookie);
      expect(client.ws.readyState).toBe(WebSocket.OPEN);
    });

    it('unset WS_ALLOWED_ORIGINS: Origin matching the Host header only is accepted', async () => {
      const { port } = t.app.getHttpServer().address() as AddressInfo;
      const origin = `http://127.0.0.1:${port}`;
      expect((await attempt({ Cookie: aliceCookie, Origin: origin })).status).toBe(101);
    });

    it('unset WS_ALLOWED_ORIGINS: Origin matching X-Forwarded-Host only is accepted', async () => {
      const result = await attempt({
        Cookie: aliceCookie,
        Origin: 'http://app.example:8080',
        Host: 'backend-internal:3000',
        'X-Forwarded-Host': 'APP.example:8080',
      });
      expect(result.status).toBe(101);
    });

    it('unset WS_ALLOWED_ORIGINS: Origin matching neither Host nor X-Forwarded-Host gets 403', async () => {
      const result = await attempt({
        Cookie: aliceCookie,
        Origin: 'http://evil.example',
        'X-Forwarded-Host': 'app.example:8080',
      });
      expect(result.status).toBe(403);
      expect((await attempt({ Cookie: aliceCookie, Origin: 'http://evil.example' })).status).toBe(403);
    });

    it('WS_ALLOWED_ORIGINS set: only listed origins pass', async () => {
      process.env.WS_ALLOWED_ORIGINS = 'http://localhost:5173, https://app.example';
      expect((await attempt({ Cookie: aliceCookie, Origin: 'http://localhost:5173' })).status).toBe(101);
      expect((await attempt({ Cookie: aliceCookie, Origin: 'https://other.example' })).status).toBe(403);
    });

    it('a 403 origin is refused before any session lookup (no cookie also gives 403)', async () => {
      expect((await attempt({ Origin: 'http://evil.example' })).status).toBe(403);
    });
  });

  describe('events', () => {
    it('tweet.created reaches the follower and the author but not a stranger, with the timeline item shape', async () => {
      const a = await connect(aliceCookie);
      const b = await connect(bobCookie);
      const c = await connect(carolCookie);

      const body = (await authed(http().post('/tweets'), aliceCookie).send({ content: 'hello' }).expect(201)).body as {
        id: number;
      };
      await a.waitFrames(1);
      await b.waitFrames(1);

      for (const client of [a, b]) {
        expect(client.frames).toHaveLength(1);
        expect(client.frames[0].type).toBe('tweet.created');
        expect(client.frames[0].data).toEqual(body);
      }
      expect(Object.keys(b.frames[0].data).sort()).toEqual([
        'author',
        'content',
        'createdAt',
        'id',
        'imageUrl',
        'likedByMe',
        'likesCount',
      ]);
      expect(b.frames[0].data.likedByMe).toBe(false);
      expect(JSON.stringify(b.frames)).not.toMatch(/email|passwordHash/);

      // A later event for the stranger proves the earlier one was not merely slow.
      await create(carolCookie, 'mine');
      await c.waitFrames(1);
      expect(c.frames).toHaveLength(1);
      expect((c.frames[0].data as { content: string }).content).toBe('mine');
      expect(a.frames).toHaveLength(1);
    });

    it('does not deliver to an unfollowed user after unfollow (same visibility as the timeline)', async () => {
      const b = await connect(bobCookie);
      await t.prisma.follow.deleteMany();
      await create(aliceCookie, 'x');
      const own = await create(bobCookie, 'bobs');
      await b.waitFrames(1);
      expect(b.frames.map((f) => (f.data as { id: number }).id)).toEqual([own.id]);
    });

    it('tweet.deleted carries only the id and reaches follower and author', async () => {
      const tweet = await create(aliceCookie, 'bye');
      const a = await connect(aliceCookie);
      const b = await connect(bobCookie);
      const c = await connect(carolCookie);

      await authed(http().delete(`/tweets/${tweet.id}`), aliceCookie).expect(204);
      await a.waitFrames(1);
      await b.waitFrames(1);
      expect(a.frames).toEqual([{ type: 'tweet.deleted', data: { id: tweet.id } }]);
      expect(b.frames).toEqual([{ type: 'tweet.deleted', data: { id: tweet.id } }]);
      await create(carolCookie, 'marker');
      await c.waitFrames(1);
      expect(c.frames.map((f) => f.type)).toEqual(['tweet.created']);
    });

    it('like.updated carries the absolute count; unlike updates it again', async () => {
      const tweet = await create(aliceCookie, 'likeme');
      const a = await connect(aliceCookie);
      const b = await connect(bobCookie);
      const c = await connect(carolCookie);

      await authed(http().post(`/tweets/${tweet.id}/like`), bobCookie).expect(204);
      await authed(http().post(`/tweets/${tweet.id}/like`), carolCookie).expect(204);
      await a.waitFrames(2);
      await b.waitFrames(2);
      expect(a.frames).toEqual([
        { type: 'like.updated', data: { tweetId: tweet.id, likesCount: 1 } },
        { type: 'like.updated', data: { tweetId: tweet.id, likesCount: 2 } },
      ]);

      await authed(http().delete(`/tweets/${tweet.id}/like`), bobCookie).expect(204);
      await a.waitFrames(3);
      expect(a.frames[2]).toEqual({ type: 'like.updated', data: { tweetId: tweet.id, likesCount: 1 } });
      expect(Object.keys(a.frames[2].data).sort()).toEqual(['likesCount', 'tweetId']);
      await b.waitFrames(3);
      // the stranger never receives anything about alice's tweet
      await create(carolCookie, 'marker');
      await c.waitFrames(1);
      expect(c.frames.map((f) => f.type)).toEqual(['tweet.created']);
    });

    it('emits nothing for an idempotent like, an idempotent unlike, a 404 delete or a 403 delete', async () => {
      const tweet = await create(aliceCookie, 'quiet');
      const a = await connect(aliceCookie);

      await authed(http().post(`/tweets/${tweet.id}/like`), bobCookie).expect(204);
      await a.waitFrames(1);
      a.frames.length = 0;

      await authed(http().post(`/tweets/${tweet.id}/like`), bobCookie).expect(204); // already liked
      await authed(http().delete(`/tweets/${tweet.id}/like`), carolCookie).expect(204); // nothing to remove
      await authed(http().delete('/tweets/999999'), aliceCookie).expect(404);
      await authed(http().delete('/tweets/999999/like'), aliceCookie).expect(404);
      await authed(http().post('/tweets/999999/like'), aliceCookie).expect(404);
      await authed(http().delete(`/tweets/${tweet.id}`), bobCookie).expect(403);

      const marker = await create(aliceCookie, 'marker');
      await a.waitFrames(1);
      expect(a.frames).toHaveLength(1);
      expect(a.frames[0].data).toMatchObject({ id: marker.id });
    });

    it('a rejected create (400) sends nothing', async () => {
      const a = await connect(aliceCookie);
      await authed(http().post('/tweets'), aliceCookie).send({ content: '' }).expect(400);
      await authed(http().post('/tweets'), aliceCookie).send({}).expect(400);
      const marker = await create(aliceCookie, 'marker');
      await a.waitFrames(1);
      expect(a.frames).toHaveLength(1);
      expect(a.frames[0].data).toMatchObject({ id: marker.id });
    });
  });

  describe('lifecycle', () => {
    it('logout closes that session sockets with 4401 and leaves other sessions open', async () => {
      const other = await cookieFor(alice);
      const mine = await connect(aliceCookie);
      const second = await connect(aliceCookie);
      const elsewhere = await connect(other);

      await authed(http().post('/auth/logout'), aliceCookie).expect(204);
      expect(await mine.waitClose()).toBe(4401);
      expect(await second.waitClose()).toBe(4401);
      expect(elsewhere.closeCode).toBeNull();
      expect(elsewhere.ws.readyState).toBe(WebSocket.OPEN);
    });

    it('closes with 4401 when the session expires while connected', async () => {
      await t.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() + 400) } });
      const client = await connect(aliceCookie);
      expect(await client.waitClose()).toBe(4401);
    });

    it('allows 5 sockets per user and closes the oldest with 4429 on the 6th', async () => {
      const clients: Client[] = [];
      for (let i = 0; i < 5; i += 1) clients.push(await connect(aliceCookie));
      const other = await connect(bobCookie);
      const sixth = await connect(aliceCookie);

      expect(await clients[0].waitClose()).toBe(4429);
      for (const c of [...clients.slice(1), sixth, other]) {
        expect(c.closeCode).toBeNull();
      }
    });

    it('ignores client frames and closes a frame over 1 KiB (1009)', async () => {
      const client = await connect(aliceCookie);
      client.ws.send('hello');
      client.ws.send(JSON.stringify({ type: 'tweet.created', data: {} }));
      client.ws.send('x'.repeat(1024));
      await new Promise((r) => setTimeout(r, 150));
      expect(client.closeCode).toBeNull();
      expect(client.frames).toEqual([]);

      client.ws.send('x'.repeat(1025));
      expect(await client.waitClose()).toBe(1009);
    });

    it('does not accept upgrades on other paths', async () => {
      const ws = new WebSocket(`${wsBase}/other`, { headers: { Cookie: aliceCookie } });
      open.push(ws);
      const outcome = await new Promise<string>((resolve) => {
        ws.on('open', () => resolve('open'));
        ws.on('error', () => resolve('error'));
        ws.on('close', () => resolve('closed'));
      });
      expect(outcome).not.toBe('open');
    });

    it('a dead client socket does not affect the HTTP response', async () => {
      const dead = await connect(bobCookie);
      dead.ws.terminate();
      const res = await authed(http().post('/tweets'), aliceCookie).send({ content: 'still ok' });
      expect(res.status).toBe(201);
    });

    it('closes every socket with 1001 when the app shuts down', async () => {
      const own = await createTestApp();
      await own.app.listen(0, '127.0.0.1');
      const { port } = own.app.getHttpServer().address() as AddressInfo;
      await request(own.app.getHttpServer()).post('/auth/register').send(alice).expect(201);
      const login = await request(own.app.getHttpServer())
        .post('/auth/login')
        .send({ identifier: alice.username, password: alice.password })
        .expect(200);
      const cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Cookie: cookie } });
      const client = new Client(ws);
      await new Promise<void>((resolve) => ws.once('open', () => resolve()));

      await own.close();
      expect(await client.waitClose()).toBe(1001);
    });
  });

  describe('existing endpoints keep their behavior with a socket connected', () => {
    it('POST /tweets: 201 with the same body keys', async () => {
      await connect(aliceCookie);
      const res = await authed(http().post('/tweets'), aliceCookie).send({ content: 'hi' });
      expect(res.status).toBe(201);
      expect(Object.keys(res.body as object).sort()).toEqual([
        'author',
        'content',
        'createdAt',
        'id',
        'imageUrl',
        'likedByMe',
        'likesCount',
      ]);
    });

    it('DELETE /tweets/:id: 204 empty body, 404 unknown, 403 foreign, 401 anonymous', async () => {
      await connect(aliceCookie);
      const tweet = await create(aliceCookie, 'x');
      await http().delete(`/tweets/${tweet.id}`).expect(401);
      const foreign = await authed(http().delete(`/tweets/${tweet.id}`), bobCookie);
      expect(foreign.status).toBe(403);
      expect(foreign.body).toEqual({ message: 'You can only delete your own tweets' });
      const ok = await authed(http().delete(`/tweets/${tweet.id}`), aliceCookie);
      expect([ok.status, ok.text]).toEqual([204, '']);
      const gone = await authed(http().delete(`/tweets/${tweet.id}`), aliceCookie);
      expect([gone.status, gone.body]).toEqual([404, { message: 'Tweet not found' }]);
    });

    it('like and unlike: 204 empty, idempotent, 404 unknown, 401 anonymous', async () => {
      await connect(aliceCookie);
      const tweet = await create(aliceCookie, 'x');
      await http().post(`/tweets/${tweet.id}/like`).expect(401);
      for (let i = 0; i < 2; i += 1) {
        const like = await authed(http().post(`/tweets/${tweet.id}/like`), bobCookie);
        expect([like.status, like.text]).toEqual([204, '']);
      }
      expect(await t.prisma.like.count()).toBe(1);
      for (let i = 0; i < 2; i += 1) {
        const unlike = await authed(http().delete(`/tweets/${tweet.id}/like`), bobCookie);
        expect([unlike.status, unlike.text]).toEqual([204, '']);
      }
      expect(await t.prisma.like.count()).toBe(0);
      const missing = await authed(http().post('/tweets/999999/like'), bobCookie);
      expect([missing.status, missing.body]).toEqual([404, { message: 'Tweet not found' }]);
    });

    it('POST /auth/logout: 204, clears the cookie, deletes the session, 401 afterwards', async () => {
      const res = await authed(http().post('/auth/logout'), aliceCookie);
      expect(res.status).toBe(204);
      expect(String(res.headers['set-cookie'])).toMatch(/sid=;/);
      expect(await t.prisma.session.count({ where: { userId: aliceId } })).toBe(0);
      await authed(http().post('/auth/logout'), aliceCookie).expect(401);
    });
  });
});
