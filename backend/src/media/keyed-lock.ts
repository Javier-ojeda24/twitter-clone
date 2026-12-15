/**
 * Runs async tasks one after another per key (FIFO), and concurrently across keys.
 * In-process only: the app is a single Node process on one SQLite file, so this is enough to
 * make "read the old value, write the new one, delete the old file" atomic per user.
 */
export class KeyedLock {
  private readonly tails = new Map<number, Promise<void>>();

  run<T>(key: number, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(task);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    });
    return result;
  }
}
