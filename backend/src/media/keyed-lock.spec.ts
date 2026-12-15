import { describe, expect, it } from 'vitest';
import { KeyedLock } from './keyed-lock.js';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('KeyedLock', () => {
  it('runs tasks of the same key one after another, in call order', async () => {
    const lock = new KeyedLock();
    const log: string[] = [];
    const task = (id: string) => async () => {
      log.push(`start ${id}`);
      await tick();
      await tick();
      log.push(`end ${id}`);
      return id;
    };
    const results = await Promise.all([lock.run(1, task('a')), lock.run(1, task('b')), lock.run(1, task('c'))]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('lets different keys run concurrently', async () => {
    const lock = new KeyedLock();
    const log: string[] = [];
    const task = (id: string) => async () => {
      log.push(`start ${id}`);
      await tick();
      log.push(`end ${id}`);
    };
    await Promise.all([lock.run(1, task('a')), lock.run(2, task('b'))]);
    expect(log.slice(0, 2)).toEqual(['start a', 'start b']);
  });

  it('keeps going after a failed task and forgets idle keys', async () => {
    const lock = new KeyedLock();
    await expect(lock.run(1, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(lock.run(1, () => Promise.resolve('ok'))).resolves.toBe('ok');
    await tick();
    expect((lock as unknown as { tails: Map<number, unknown> }).tails.size).toBe(0);
  });
});
