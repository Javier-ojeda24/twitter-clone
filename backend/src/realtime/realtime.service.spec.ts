import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionEvents } from '../auth/session-events.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { FakeSocket } from '../../test/helpers/fake-socket.js';
import { PING_INTERVAL_MS, RealtimeService } from './realtime.service.js';
import type { TweetCreatedData } from './realtime.types.js';

const tweet: TweetCreatedData = {
  id: 7,
  content: 'hi',
  imageUrl: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  author: { id: 1, username: 'a', name: 'A', avatarUrl: null },
  likesCount: 0,
  likedByMe: false,
};

function build(followers: number[] = [2]) {
  const prisma = {
    follow: {
      findMany: vi
        .fn()
        .mockResolvedValue(followers.map((followerId) => ({ followerId }))),
    },
    tweet: { findUnique: vi.fn().mockResolvedValue({ authorId: 1 }) },
    like: { count: vi.fn().mockResolvedValue(3) },
  };
  const events = new SessionEvents();
  const service = new RealtimeService(
    prisma as unknown as PrismaService,
    events,
  );
  service.onModuleInit();
  const connect = (
    userId: number,
    token = `tok${userId}`,
    expiresAt = new Date(Date.now() + 60_000),
  ) => {
    const socket = new FakeSocket();
    return { socket, conn: service.register(socket, userId, token, expiresAt) };
  };
  return { service, prisma, events, connect };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('RealtimeService', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setInterval',
        'setTimeout',
        'clearInterval',
        'clearTimeout',
        'Date',
      ],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('delivers tweet.created to the followers and the author only, as a {type,data} text frame', async () => {
    const { service, connect } = build([2]);
    const author = connect(1);
    const follower = connect(2);
    const stranger = connect(3);

    service.tweetCreated(1, tweet);
    await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(1));

    const frame = follower.socket.frames()[0];
    expect(frame.type).toBe('tweet.created');
    expect(frame.data).toEqual(JSON.parse(JSON.stringify(tweet)));
    expect(author.socket.sent).toHaveLength(1);
    expect(stranger.socket.sent).toHaveLength(0);
  });

  it('never leaks email or passwordHash and only sends whitelisted tweet fields', async () => {
    const { service, connect } = build([]);
    const author = connect(1);
    const dirty = {
      ...tweet,
      email: 'x@y.z',
      passwordHash: 'h',
      author: { ...tweet.author, email: 'x@y.z', passwordHash: 'h' },
    };
    service.tweetCreated(1, dirty as unknown as TweetCreatedData);
    await vi.waitFor(() => expect(author.socket.sent).toHaveLength(1));
    expect(author.socket.sent[0]).not.toMatch(/email|passwordHash/);
    const data = author.socket.frames()[0].data as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual([
      'author',
      'content',
      'createdAt',
      'id',
      'imageUrl',
      'likedByMe',
      'likesCount',
    ]);
    expect(Object.keys(data.author as object).sort()).toEqual([
      'avatarUrl',
      'id',
      'name',
      'username',
    ]);
  });

  it('delivers tweet.deleted with only the id', async () => {
    const { service, connect } = build([2]);
    const follower = connect(2);
    service.tweetDeleted(1, 7);
    await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(1));
    expect(follower.socket.frames()[0]).toEqual({
      type: 'tweet.deleted',
      data: { id: 7 },
    });
  });

  it('delivers like.updated with the absolute count read from the database', async () => {
    const { service, prisma, connect } = build([2]);
    const follower = connect(2);
    service.likeUpdated(7);
    await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(1));
    expect(prisma.like.count).toHaveBeenCalledWith({ where: { tweetId: 7 } });
    expect(follower.socket.frames()[0]).toEqual({
      type: 'like.updated',
      data: { tweetId: 7, likesCount: 3 },
    });
  });

  it('skips like.updated when the tweet vanished', async () => {
    const { service, prisma, connect } = build([2]);
    const follower = connect(2);
    prisma.tweet.findUnique.mockResolvedValue(null);
    service.likeUpdated(7);
    await flush();
    expect(follower.socket.sent).toHaveLength(0);
  });

  it('does not query anything when nobody is connected', async () => {
    const { service, prisma } = build();
    service.tweetDeleted(1, 7);
    await flush();
    expect(prisma.follow.findMany).not.toHaveBeenCalled();
  });

  it('a socket whose send throws does not stop the others nor throw to the caller', async () => {
    const { service, connect } = build([2]);
    const bad = connect(2);
    const good = connect(1);
    bad.socket.failSend = true;
    expect(() => service.tweetDeleted(1, 7)).not.toThrow();
    await vi.waitFor(() => expect(good.socket.sent).toHaveLength(1));
  });

  it('swallows database failures while publishing', async () => {
    const { service, prisma, connect } = build();
    connect(1);
    prisma.follow.findMany.mockRejectedValue(new Error('db down'));
    expect(() => service.tweetDeleted(1, 7)).not.toThrow();
    await flush();
  });

  it('closes the 6th socket of a user: the oldest gets 4429', () => {
    const { connect } = build();
    const first = connect(1);
    for (let i = 0; i < 5; i += 1) connect(1);
    expect(first.socket.closed?.code).toBe(4429);
  });

  it('closes the sockets of a logged-out session with 4401, leaving other sessions alone', () => {
    const { events, connect } = build();
    const a = connect(1, 'tokA');
    const b = connect(1, 'tokB');
    events.emitLogout('tokA');
    expect(a.socket.closed?.code).toBe(4401);
    expect(b.socket.closed).toBeNull();
  });

  it('closes with 4401 when the session expires', () => {
    const { connect } = build();
    const a = connect(1, 'tokA', new Date(Date.now() + 1000));
    vi.advanceTimersByTime(999);
    expect(a.socket.closed).toBeNull();
    vi.advanceTimersByTime(2);
    expect(a.socket.closed?.code).toBe(4401);
  });

  it('pings every 25 s and terminates sockets that missed the pong', () => {
    const { connect } = build();
    const a = connect(1);
    const b = connect(2);
    expect(PING_INTERVAL_MS).toBe(25_000);

    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect([a.socket.pings, b.socket.pings]).toEqual([1, 1]);
    a.socket.emit('pong');

    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect(a.socket.terminated).toBe(false);
    expect(a.socket.pings).toBe(2);
    expect(b.socket.terminated).toBe(true);
  });

  it('clears the expiry timer and the registry entry when a socket closes', () => {
    const { service, connect } = build();
    const a = connect(1);
    expect(vi.getTimerCount()).toBe(2);
    a.socket.emit('close');
    expect(service.connectionCount).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('on module destroy closes every socket, stops the ping interval and unsubscribes from logout', () => {
    const { service, events, connect } = build();
    const a = connect(1);
    service.onModuleDestroy();
    expect(a.socket.closed?.code).toBe(1001);
    expect(vi.getTimerCount()).toBe(0);
    expect(service.connectionCount).toBe(0);
    expect(events.listenerCount()).toBe(0);
  });

  describe('like.updated ordering', () => {
    const deferred = <T>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    };
    const pendingKeys = (service: RealtimeService) =>
      (service as unknown as { likeLock: { tails: Map<number, unknown> } })
        .likeLock.tails.size;

    it('delivers frames in call order for one tweet even if the first read resolves last', async () => {
      const { service, prisma, connect } = build([2]);
      const follower = connect(2);
      const first = deferred<number>();
      const second = deferred<number>();
      prisma.like.count
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);

      service.likeUpdated(7);
      service.likeUpdated(7);
      await flush();
      second.resolve(5);
      await flush();
      first.resolve(4);
      await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(2));

      const counts = follower.socket
        .frames()
        .map((f) => (f.data as { likesCount: number }).likesCount);
      expect(counts).toEqual([4, 5]);
    });

    it('does not block a different tweet', async () => {
      const { service, prisma, connect } = build([2]);
      const follower = connect(2);
      const stuck = deferred<number>();
      prisma.like.count
        .mockReturnValueOnce(stuck.promise)
        .mockResolvedValueOnce(9);

      service.likeUpdated(7);
      service.likeUpdated(8);
      await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(1));
      expect(follower.socket.frames()[0].data).toEqual({
        tweetId: 8,
        likesCount: 9,
      });
      stuck.resolve(1);
      await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(2));
    });

    it('cleans the queue key once the chain drains', async () => {
      const { service, connect } = build([2]);
      const follower = connect(2);
      service.likeUpdated(7);
      service.likeUpdated(7);
      service.likeUpdated(8);
      expect(pendingKeys(service)).toBe(2);
      await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(3));
      await flush();
      expect(pendingKeys(service)).toBe(0);
    });

    it('a failing job does not block the next one nor throw to the caller', async () => {
      const { service, prisma, connect } = build([2]);
      const follower = connect(2);
      prisma.tweet.findUnique.mockRejectedValueOnce(new Error('db down'));
      expect(() => service.likeUpdated(7)).not.toThrow();
      service.likeUpdated(7);
      await vi.waitFor(() => expect(follower.socket.sent).toHaveLength(1));
      await flush();
      expect(pendingKeys(service)).toBe(0);
    });
  });
});
