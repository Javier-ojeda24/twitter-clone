import type { IncomingMessage } from 'node:http';
import { Logger } from '@nestjs/common';
import { OnGatewayConnection, OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import type { WebSocket, WebSocketServer } from 'ws';
import { AuthService, sha256Hex } from '../auth/auth.service.js';
import { isOriginAllowed, parseSessionCookie } from './handshake.js';
import { RealtimeService } from './realtime.service.js';

/** Client frames are never read; a frame over 1 KiB makes ws close the socket (1009). */
export const MAX_CLIENT_PAYLOAD = 1024;

interface Handshake {
  tokenHash: string;
  userId: number;
  expiresAt: Date;
}
type Refusal = { status: number; message: string };
type Verdict = (result: boolean, code?: number, message?: string) => void;

@WebSocketGateway({ path: '/ws', maxPayload: MAX_CLIENT_PAYLOAD })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);
  /** Handshake result handed from verifyClient to handleConnection for the same request. */
  private readonly accepted = new WeakMap<IncomingMessage, Handshake>();

  constructor(
    private readonly auth: AuthService,
    private readonly realtime: RealtimeService,
  ) {}

  /** ws reads options.verifyClient on every upgrade, so the injected services can be used here. */
  afterInit(server: WebSocketServer): void {
    server.options.verifyClient = (info: { req: IncomingMessage }, done: Verdict) => {
      this.verify(info.req).then(
        (result) => {
          if ('status' in result) {
            done(false, result.status, result.message);
            return;
          }
          this.accepted.set(info.req, result);
          done(true);
        },
        (error: unknown) => {
          this.logger.error(`handshake failed: ${String(error)}`);
          done(false, 500, 'Internal Server Error');
        },
      );
    };
  }

  handleConnection(client: WebSocket, req: IncomingMessage): void {
    const handshake = this.accepted.get(req);
    this.accepted.delete(req);
    if (!handshake) {
      client.close(4401, 'Unauthorized');
      return;
    }
    this.realtime.register(client, handshake.userId, handshake.tokenHash, handshake.expiresAt);
  }

  private async verify(req: IncomingMessage): Promise<Handshake | Refusal> {
    if (!isOriginAllowed(req.headers.origin, req.headers)) {
      return { status: 403, message: 'Forbidden' };
    }
    const token = parseSessionCookie(req.headers.cookie);
    const session = token ? await this.auth.findSession(token) : null;
    if (!token || !session) {
      return { status: 401, message: 'Unauthorized' };
    }
    return { tokenHash: sha256Hex(token), userId: session.user.id, expiresAt: session.expiresAt };
  }
}
