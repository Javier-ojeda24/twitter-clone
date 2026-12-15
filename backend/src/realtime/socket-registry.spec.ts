import { describe, expect, it } from 'vitest';
import { FakeSocket } from '../../test/helpers/fake-socket.js';
import { MAX_SOCKETS_PER_USER, SocketRegistry } from './socket-registry.js';
import type { Connection } from './realtime.types.js';

const conn = (userId: number, tokenHash = `t${userId}`): Connection => ({
  socket: new FakeSocket(),
  userId,
  tokenHash,
  alive: true,
});

describe('SocketRegistry', () => {
  it('caps a user at 5 sockets and evicts the oldest first', () => {
    const registry = new SocketRegistry();
    const all = Array.from({ length: MAX_SOCKETS_PER_USER + 1 }, () => conn(1));
    const evicted = all.flatMap((c) => registry.add(c));

    expect(MAX_SOCKETS_PER_USER).toBe(5);
    expect(evicted).toEqual([all[0]]);
    expect(registry.forUsers([1])).toEqual(all.slice(1));
  });

  it('does not count other users against the cap', () => {
    const registry = new SocketRegistry();
    for (let i = 0; i < 5; i += 1) registry.add(conn(1));
    expect(registry.add(conn(2))).toEqual([]);
    expect(registry.size).toBe(6);
  });

  it('removes a connection and forgets empty users', () => {
    const registry = new SocketRegistry();
    const a = conn(1);
    registry.add(a);
    registry.remove(a);
    registry.remove(a);
    expect(registry.size).toBe(0);
    expect(registry.forUsers([1])).toEqual([]);
  });

  it('selects by user ids (ignoring unknown ids) and by session', () => {
    const registry = new SocketRegistry();
    const a = conn(1, 'sa');
    const b = conn(2, 'sb');
    const c = conn(1, 'sb2');
    [a, b, c].forEach((x) => registry.add(x));
    expect(registry.forUsers([1, 99])).toEqual([a, c]);
    expect(registry.forSession('sb')).toEqual([b]);
    expect(registry.all()).toHaveLength(3);
  });
});
