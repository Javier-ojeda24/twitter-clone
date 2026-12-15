import type { Connection } from './realtime.types.js';

export const MAX_SOCKETS_PER_USER = 5;

/** Live sockets grouped by user, oldest first. Pure data structure: no I/O. */
export class SocketRegistry {
  private readonly byUser = new Map<number, Connection[]>();

  /** Registers the connection and returns the connections that must be closed to respect the per-user cap. */
  add(connection: Connection): Connection[] {
    const list = this.byUser.get(connection.userId) ?? [];
    list.push(connection);
    this.byUser.set(connection.userId, list);
    return list.splice(0, Math.max(0, list.length - MAX_SOCKETS_PER_USER));
  }

  remove(connection: Connection): void {
    const list = this.byUser.get(connection.userId);
    if (!list) return;
    const index = list.indexOf(connection);
    if (index >= 0) list.splice(index, 1);
    if (list.length === 0) this.byUser.delete(connection.userId);
  }

  forUsers(userIds: Iterable<number>): Connection[] {
    const out: Connection[] = [];
    for (const id of userIds) out.push(...(this.byUser.get(id) ?? []));
    return out;
  }

  forSession(tokenHash: string): Connection[] {
    return this.all().filter((c) => c.tokenHash === tokenHash);
  }

  all(): Connection[] {
    return [...this.byUser.values()].flat();
  }

  get size(): number {
    let total = 0;
    for (const list of this.byUser.values()) total += list.length;
    return total;
  }

  clear(): void {
    this.byUser.clear();
  }
}
