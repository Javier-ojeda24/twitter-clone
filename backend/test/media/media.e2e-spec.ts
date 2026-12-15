import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TestApp } from '../helpers/test-app.js';

const alice = { email: 'alice@example.com', username: 'Alice_01', name: 'Alice', password: 'correct-horse' };
const bob = { email: 'bob@example.com', username: 'Bob_02', name: 'Bob', password: 'battery-staple' };

const png = (extra = 64) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(extra, 7)]);
const jpeg = (extra = 64) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(extra, 9)]);
const webp = (extra = 64) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBP'), Buffer.alloc(extra, 5)]);
const MAX = 5 * 1024 * 1024;
const NAME = /^\/media\/[a-f0-9]{32}\.(jpg|png|webp)$/;
const UNSUPPORTED = { message: 'Unsupported image type' };
const TOO_LARGE = { message: 'Image too large' };

interface AttachOpts {
  field?: string;
  filename?: string;
  contentType?: string;
}
type Items = { items: { avatarUrl: string | null }[] };

describe('image uploads (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const files = () => readdirSync(t.uploadDir);
  const register = async (u: typeof alice) =>
    (await http().post('/auth/register').send(u).expect(201)).body as { id: number };
  const cookieFor = async (identifier: string, password: string) => {
    const res = await http().post('/auth/login').send({ identifier, password }).expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  };
  const tweetWith = (cookie: string | undefined, content: string, file?: Buffer, opts: AttachOpts = {}) => {
    const req = http().post('/tweets');
    if (cookie) req.set('Cookie', cookie);
    req.field('content', content);
    if (file) {
      req.attach(opts.field ?? 'image', file, {
        filename: opts.filename ?? 'pic.bin',
        contentType: opts.contentType ?? 'application/octet-stream',
      });
    }
    return req;
  };
  const putAvatar = (cookie: string | undefined, file?: Buffer, opts: AttachOpts = {}) => {
    const req = http().put('/users/me/avatar');
    if (cookie) req.set('Cookie', cookie);
    if (file) {
      req.attach(opts.field ?? 'avatar', file, {
        filename: opts.filename ?? 'me.bin',
        contentType: opts.contentType ?? 'application/octet-stream',
      });
    }
    return req;
  };
  const delAvatar = (cookie?: string) => {
    const req = http().delete('/users/me/avatar');
    if (cookie) req.set('Cookie', cookie);
    return req;
  };
  const stored = (url: string) => url.replace('/media/', '');
  const urlOf = (res: { body: unknown }) => (res.body as { avatarUrl: string }).avatarUrl;

  let aliceId: number;
  let aliceCookie: string;
  let bobCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.prisma.tweet.deleteMany();
    await t.prisma.session.deleteMany();
    await t.prisma.user.deleteMany();
    for (const f of files()) {
      await unlink(join(t.uploadDir, f));
    }
    aliceId = (await register(alice)).id;
    await register(bob);
    aliceCookie = await cookieFor('alice_01', alice.password);
    bobCookie = await cookieFor('bob_02', bob.password);
  });

  describe('POST /tweets with an image', () => {
    it.each([
      ['png', 'image/png', png()],
      ['jpg', 'image/jpeg', jpeg()],
      ['webp', 'image/webp', webp()],
    ])('201 stores a %s, serves identical bytes with exact headers', async (ext, mime, bytes) => {
      const res = await tweetWith(aliceCookie, 'with pic', bytes);

      expect(res.status).toBe(201);
      const body = res.body as { imageUrl: string; author: { avatarUrl: unknown } };
      expect(body.imageUrl).toMatch(NAME);
      expect(body.imageUrl.endsWith(`.${ext}`)).toBe(true);
      expect(body.author.avatarUrl).toBeNull();
      expect(files()).toEqual([stored(body.imageUrl)]);
      expect(Object.keys(res.body as object)).not.toContain('imageFile');

      const got = await http().get(body.imageUrl);
      expect(got.status).toBe(200);
      expect(got.headers['content-type']).toBe(mime);
      expect(got.headers['x-content-type-options']).toBe('nosniff');
      expect(got.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(Buffer.from(got.body as Buffer).equals(bytes)).toBe(true);
    });

    it('decides by magic bytes, not by client file name or content-type', async () => {
      const res = await tweetWith(aliceCookie, 'liar', png(), { filename: 'x.jpg', contentType: 'image/jpeg' });
      expect(res.status).toBe(201);
      expect((res.body as { imageUrl: string }).imageUrl.endsWith('.png')).toBe(true);
    });

    it('still 201 with imageUrl null for JSON and for image-less multipart', async () => {
      const json = await http().post('/tweets').set('Cookie', aliceCookie).send({ content: 'plain' });
      expect(json.status).toBe(201);
      expect((json.body as { imageUrl: unknown }).imageUrl).toBeNull();
      const multi = await tweetWith(aliceCookie, 'plain multipart');
      expect(multi.status).toBe(201);
      expect((multi.body as { imageUrl: unknown }).imageUrl).toBeNull();
      expect(files()).toEqual([]);
    });

    it('401 without a session leaves no file and no row', async () => {
      const res = await tweetWith(undefined, 'hi', png());
      expect(res.status).toBe(401);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it.each([
      ['text named .png', Buffer.from('hello, not an image'), 'a.png', 'image/png'],
      ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'a.svg', 'image/svg+xml'],
      ['GIF', Buffer.from('GIF89a\x01\x00\x01\x00'), 'a.gif', 'image/gif'],
    ])('415 for %s; no row, no file', async (_l, bytes, filename, contentType) => {
      const res = await tweetWith(aliceCookie, 'bad', bytes, { filename, contentType });
      expect(res.status).toBe(415);
      expect(res.body).toEqual(UNSUPPORTED);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('413 above 5 MiB; no row, no file', async () => {
      const res = await tweetWith(aliceCookie, 'big', png(MAX + 1 - 8));
      expect(res.status).toBe(413);
      expect(res.body).toEqual(TOO_LARGE);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('201 for exactly 5 MiB', async () => {
      const bytes = png(MAX - 8);
      expect(bytes.length).toBe(MAX);
      const res = await tweetWith(aliceCookie, 'exact', bytes);
      expect(res.status).toBe(201);
      expect(files()).toHaveLength(1);
    });

    it.each([
      ['281 chars', 'a'.repeat(281)],
      ['whitespace only', '  \n '],
    ])('400 for invalid text (%s) with a valid image; no file', async (_l, content) => {
      const res = await tweetWith(aliceCookie, content, png());
      expect(res.status).toBe(400);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('400 for an image in the wrong field; nothing stored', async () => {
      const res = await tweetWith(aliceCookie, 'hi', png(), { field: 'photo' });
      expect(res.status).toBe(400);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('400 for an unknown text field authorId; nothing stored', async () => {
      const res = await tweetWith(aliceCookie, 'hi', png()).field('authorId', '999');
      expect(res.status).toBe(400);
      expect(files()).toEqual([]);
      expect(await t.prisma.tweet.count()).toBe(0);
    });

    it('deleting the tweet removes the file; a non-owner 403 keeps it', async () => {
      const res = await tweetWith(aliceCookie, 'pic', png());
      const { id, imageUrl } = res.body as { id: number; imageUrl: string };

      const forbidden = await http().delete(`/tweets/${id}`).set('Cookie', bobCookie);
      expect(forbidden.status).toBe(403);
      expect(files()).toEqual([stored(imageUrl)]);
      expect((await http().get(imageUrl)).status).toBe(200);

      const removed = await http().delete(`/tweets/${id}`).set('Cookie', aliceCookie);
      expect(removed.status).toBe(204);
      expect(files()).toEqual([]);
      expect((await http().get(imageUrl)).status).toBe(404);
    });

    it('timeline items carry imageUrl and author.avatarUrl', async () => {
      await putAvatar(aliceCookie, jpeg()).expect(200);
      const withPic = await tweetWith(aliceCookie, 'pic', webp());
      await http().post('/tweets').set('Cookie', aliceCookie).send({ content: 'plain' }).expect(201);

      const res = await http().get('/timeline').set('Cookie', aliceCookie).expect(200);
      type Item = { content: string; imageUrl: string | null; author: { avatarUrl: string | null } };
      const items = (res.body as { items: Item[] }).items;
      const byContent = Object.fromEntries(items.map((i) => [i.content, i]));
      expect(byContent.pic.imageUrl).toBe((withPic.body as { imageUrl: string }).imageUrl);
      expect(byContent.plain.imageUrl).toBeNull();
      expect(byContent.pic.author.avatarUrl).toMatch(NAME);
    });
  });

  describe('avatar', () => {
    it('PUT 200 returns the user body with avatarUrl and stores the file', async () => {
      const res = await putAvatar(aliceCookie, png());
      expect(res.status).toBe(200);
      const body = res.body as { id: number; email: string; avatarUrl: string };
      expect(body.id).toBe(aliceId);
      expect(body.email).toBe(alice.email);
      expect(body.avatarUrl).toMatch(NAME);
      expect(Object.keys(res.body as object).sort()).toEqual([
        'avatarUrl',
        'bio',
        'createdAt',
        'email',
        'id',
        'name',
        'username',
      ]);
      expect(files()).toEqual([stored(body.avatarUrl)]);
      expect((await http().get(body.avatarUrl)).status).toBe(200);
    });

    it('exposes avatarUrl in me, login, register, profile (no email), PATCH, lists and search', async () => {
      const before = await http().get('/auth/me').set('Cookie', aliceCookie).expect(200);
      expect(urlOf(before)).toBeNull();
      expect(urlOf(await http().get('/users/Alice_01').expect(200))).toBeNull();

      const url = urlOf(await putAvatar(aliceCookie, webp()));
      expect(urlOf(await http().get('/auth/me').set('Cookie', aliceCookie).expect(200))).toBe(url);
      const login = await http().post('/auth/login').send({ identifier: 'alice_01', password: alice.password });
      expect(urlOf(login)).toBe(url);
      const profile = await http().get('/users/Alice_01').expect(200);
      expect(urlOf(profile)).toBe(url);
      expect(Object.keys(profile.body as object)).not.toContain('email');
      const patch = await http().patch('/users/me').set('Cookie', aliceCookie).send({ name: 'Alice 2' });
      expect(patch.status).toBe(200);
      expect(urlOf(patch)).toBe(url);
      const reg = await http()
        .post('/auth/register')
        .send({ email: 'c@example.com', username: 'carol', name: 'C', password: 'password-123' })
        .expect(201);
      expect(urlOf(reg)).toBeNull();

      await http().post('/users/Alice_01/follow').set('Cookie', bobCookie);
      await http().post('/users/Bob_02/follow').set('Cookie', aliceCookie);
      const followers = (await http().get('/users/Alice_01/followers').expect(200)).body as Items;
      expect(followers.items).toHaveLength(1);
      expect(followers.items[0].avatarUrl).toBeNull();
      const following = (await http().get('/users/Alice_01/following').expect(200)).body as Items;
      expect(following.items[0].avatarUrl).toBeNull();
      const bobFollowers = (await http().get('/users/Bob_02/followers').expect(200)).body as Items;
      expect(bobFollowers.items[0].avatarUrl).toBe(url);
      const search = (await http().get('/search/users').query({ q: 'alice' }).expect(200)).body as Items;
      expect(search.items[0].avatarUrl).toBe(url);
      const searchBob = (await http().get('/search/users').query({ q: 'bob' }).expect(200)).body as Items;
      expect(searchBob.items[0].avatarUrl).toBeNull();
    });

    it('replacing deletes the old file', async () => {
      const first = urlOf(await putAvatar(aliceCookie, png()));
      const second = urlOf(await putAvatar(aliceCookie, jpeg()));
      expect(second).not.toBe(first);
      expect(files()).toEqual([stored(second)]);
      expect((await http().get(first)).status).toBe(404);
    });

    it('400 for an unknown text field (like POST /tweets); the previous avatar and file stay', async () => {
      const first = urlOf(await putAvatar(aliceCookie, png()));
      const res = await putAvatar(aliceCookie, jpeg()).field('name', 'hacked');
      expect(res.status).toBe(400);
      expect(files()).toEqual([stored(first)]);
      const me = await http().get('/auth/me').set('Cookie', aliceCookie).expect(200);
      expect((me.body as { avatarUrl: string; name: string }).avatarUrl).toBe(first);
      expect((me.body as { name: string }).name).toBe('Alice');
    });

    it('DELETE 200 returns avatarUrl null, removes the file, and is idempotent', async () => {
      await putAvatar(aliceCookie, png()).expect(200);
      const res = await delAvatar(aliceCookie);
      expect(res.status).toBe(200);
      expect(urlOf(res)).toBeNull();
      expect((res.body as { id: number }).id).toBe(aliceId);
      expect(files()).toEqual([]);
      const again = await delAvatar(aliceCookie);
      expect(again.status).toBe(200);
      expect(urlOf(again)).toBeNull();
    });

    it('DELETE without a session is 401', async () => {
      expect((await delAvatar()).status).toBe(401);
    });

    it.each([
      ['400 without a file', 400, { message: 'Avatar file is required' }, undefined],
      ['415 for a non-image', 415, UNSUPPORTED, Buffer.from('plain text')],
      ['413 for too large', 413, TOO_LARGE, png(MAX)],
    ])('%s keeps the previous avatar and file', async (_l, status, expected, bytes) => {
      const prev = urlOf(await putAvatar(aliceCookie, png()));
      const res = await putAvatar(aliceCookie, bytes);
      expect(res.status).toBe(status);
      expect(res.body).toEqual(expected);
      expect(files()).toEqual([stored(prev)]);
      const me = await http().get('/auth/me').set('Cookie', aliceCookie).expect(200);
      expect(urlOf(me)).toBe(prev);
    });

    it('401 without a session keeps the previous avatar and file', async () => {
      const prev = urlOf(await putAvatar(aliceCookie, png()));
      expect((await putAvatar(undefined, jpeg())).status).toBe(401);
      expect(files()).toEqual([stored(prev)]);
    });
  });

  describe('GET /media/:name', () => {
    const hex = 'a'.repeat(32);
    it.each([
      ['unknown name', `/media/${hex}.png`],
      ['wrong extension', `/media/${hex}.gif`],
      ['short name', '/media/abc.png'],
      ['upper-case hex', `/media/${'A'.repeat(32)}.png`],
      ['encoded traversal', '/media/..%2F..%2Fpackage.json'],
      ['dot dot', '/media/..'],
    ])('404 for %s', async (_l, path) => {
      const res = await http().get(path);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ message: 'Not found' });
    });

    it('404 for a file in the upload dir this app did not store', async () => {
      writeFileSync(join(t.uploadDir, 'secret.txt'), 'top secret');
      writeFileSync(join(t.uploadDir, 'plain.png'), png());
      expect((await http().get('/media/secret.txt')).status).toBe(404);
      expect((await http().get('/media/plain.png')).status).toBe(404);
      expect(existsSync(join(t.uploadDir, 'secret.txt'))).toBe(true);
    });

    it('is public (no session needed)', async () => {
      const res = await tweetWith(aliceCookie, 'pic', png());
      expect((await http().get((res.body as { imageUrl: string }).imageUrl)).status).toBe(200);
    });
  });
});
