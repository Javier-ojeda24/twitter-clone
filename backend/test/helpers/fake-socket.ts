import { EventEmitter } from 'node:events';
import type { LiveSocket } from '../../src/realtime/realtime.types.js';

/** In-memory stand-in for a ws socket used by the realtime unit specs. */
export class FakeSocket extends EventEmitter implements LiveSocket {
  sent: string[] = [];
  closed: { code: number; reason?: string } | null = null;
  terminated = false;
  pings = 0;
  failSend = false;

  send(data: string, cb?: (error?: Error) => void): void {
    if (this.failSend) {
      throw new Error('send failed');
    }
    this.sent.push(data);
    cb?.();
  }
  close(code: number, reason?: string): void {
    this.closed = { code, reason };
    this.emit('close', code);
  }
  terminate(): void {
    this.terminated = true;
    this.emit('close', 1006);
  }
  ping(): void {
    this.pings += 1;
  }
  frames(): { type: string; data: unknown }[] {
    return this.sent.map((s) => JSON.parse(s) as { type: string; data: unknown });
  }
}
