import { Injectable } from '@nestjs/common';

type LogoutListener = (tokenHash: string) => void;

/** Tiny in-process hook so other modules (realtime) learn when a session ends, without a circular import. */
@Injectable()
export class SessionEvents {
  private readonly listeners = new Set<LogoutListener>();

  /** Subscribes to logouts (SHA-256 hex of the raw token); returns the unsubscribe function. */
  onLogout(listener: LogoutListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** A listener failure never reaches the caller (logout must not fail because of it). */
  emitLogout(tokenHash: string): void {
    for (const listener of this.listeners) {
      try {
        listener(tokenHash);
      } catch {
        // ignored on purpose
      }
    }
  }

  listenerCount(): number {
    return this.listeners.size;
  }
}
