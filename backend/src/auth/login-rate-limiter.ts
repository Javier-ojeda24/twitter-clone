import { Injectable } from '@nestjs/common';

/** Failed logins allowed per client address and identifier inside the window. */
export const MAX_FAILURES_PER_IDENTIFIER = 5;
/** Failed logins allowed per client address (any identifier) inside the window: stops password spraying. */
export const MAX_FAILURES_PER_ADDRESS = 50;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Upper bound of tracked keys, so spraying random identifiers cannot grow memory without limit. */
const MAX_TRACKED_KEYS = 10_000;

export const identifierKey = (address: string, identifier: string): string =>
  `id:${address}|${identifier.trim().toLowerCase()}`;
export const addressKey = (address: string): string => `ip:${address}`;

/**
 * In-memory sliding window of failed logins. State lives in this process only: it resets on restart
 * and is not shared between replicas (documented limitation).
 */
@Injectable()
export class LoginRateLimiter {
  private readonly failures = new Map<string, number[]>();

  /** Seconds the caller must wait before trying again; 0 when the key is under its limit. */
  retryAfterSeconds(key: string, max: number, now = Date.now()): number {
    const recent = this.recent(key, now);
    if (recent.length < max) {
      return 0;
    }
    // The block lifts when enough old failures leave the window to get back under the limit.
    const unblockAt = recent[recent.length - max] + LOGIN_WINDOW_MS;
    return Math.max(1, Math.ceil((unblockAt - now) / 1000));
  }

  /**
   * Counts one attempt for this key. The controller records the attempt BEFORE it awaits the password
   * check (the check and the recording happen in the same synchronous step), so parallel requests
   * cannot all pass the limit before the first failure lands.
   */
  recordFailure(key: string, now = Date.now()): void {
    const recent = this.recent(key, now);
    recent.push(now);
    // Re-insert so the Map iteration order stays "least recently failed first".
    this.failures.delete(key);
    this.failures.set(key, recent);
    if (this.failures.size > MAX_TRACKED_KEYS) {
      this.evict(now);
    }
  }

  /** Takes back the most recent attempt of this key (a login that did not fail on credentials). */
  forgive(key: string, now = Date.now()): void {
    const recent = this.recent(key, now);
    recent.pop();
    if (recent.length === 0) {
      this.failures.delete(key);
    } else {
      this.failures.set(key, recent);
    }
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  clear(): void {
    this.failures.clear();
  }

  private recent(key: string, now: number): number[] {
    const kept = (this.failures.get(key) ?? []).filter((at) => now - at < LOGIN_WINDOW_MS);
    if (kept.length === 0) {
      this.failures.delete(key);
    }
    return kept;
  }

  private evict(now: number): void {
    for (const [key, times] of this.failures) {
      if (times.every((at) => now - at >= LOGIN_WINDOW_MS)) {
        this.failures.delete(key);
      }
    }
    for (const key of this.failures.keys()) {
      if (this.failures.size <= MAX_TRACKED_KEYS) {
        break;
      }
      this.failures.delete(key);
    }
  }
}
