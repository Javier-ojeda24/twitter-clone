import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { SessionEvents } from '../auth/session-events.js';
import { KeyedLock } from '../media/keyed-lock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CLOSE_SESSION_ENDED,
  CLOSE_TOO_MANY_SOCKETS,
  type Connection,
  type LiveSocket,
  type RealtimeEvent,
  type TweetCreatedData,
} from './realtime.types.js';
import { SocketRegistry } from './socket-registry.js';

export const PING_INTERVAL_MS = 25_000;
const MAX_TIMEOUT_MS = 2_147_483_647;

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly registry = new SocketRegistry();
  /** Serializes like.updated work per tweet so count reads and sends keep invocation order. */
  private readonly likeLock = new KeyedLock();
  private pingTimer?: NodeJS.Timeout;
  private unsubscribeLogout?: () => void;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessionEvents: SessionEvents,
  ) {}

  onModuleInit(): void {
    this.unsubscribeLogout = this.sessionEvents.onLogout((tokenHash) => {
      for (const connection of this.registry.forSession(tokenHash)) {
        connection.socket.close(CLOSE_SESSION_ENDED, 'Session ended');
      }
    });
    this.pingTimer = setInterval(() => this.pingAll(), PING_INTERVAL_MS);
    this.pingTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = undefined;
    this.unsubscribeLogout?.();
    this.unsubscribeLogout = undefined;
    for (const connection of this.registry.all()) {
      clearTimeout(connection.expiryTimer);
      try {
        connection.socket.close(1001, 'Server shutting down');
      } catch {
        // already closing
      }
    }
    this.registry.clear();
  }

  get connectionCount(): number {
    return this.registry.size;
  }

  /** Tracks an authenticated socket: per-user cap, pong tracking, session-expiry close, cleanup on close. */
  register(
    socket: LiveSocket,
    userId: number,
    tokenHash: string,
    expiresAt: Date,
  ): Connection {
    const connection: Connection = { socket, userId, tokenHash, alive: true };
    socket.on('pong', () => {
      connection.alive = true;
    });
    socket.on('error', (error) => {
      this.logger.debug(`socket error: ${String(error)}`);
    });
    socket.on('close', () => {
      clearTimeout(connection.expiryTimer);
      this.registry.remove(connection);
    });

    const delay = Math.min(
      Math.max(expiresAt.getTime() - Date.now(), 0),
      MAX_TIMEOUT_MS,
    );
    connection.expiryTimer = setTimeout(
      () => socket.close(CLOSE_SESSION_ENDED, 'Session expired'),
      delay,
    );
    connection.expiryTimer.unref();

    for (const evicted of this.registry.add(connection)) {
      evicted.socket.close(CLOSE_TOO_MANY_SOCKETS, 'Too many connections');
    }
    return connection;
  }

  /** Publish API. Fire-and-forget: never throws and never delays the caller. */
  tweetCreated(authorId: number, tweet: TweetCreatedData): void {
    const data: TweetCreatedData = {
      id: tweet.id,
      content: tweet.content,
      imageUrl: tweet.imageUrl,
      createdAt: tweet.createdAt,
      author: {
        id: tweet.author.id,
        username: tweet.author.username,
        name: tweet.author.name,
        avatarUrl: tweet.author.avatarUrl,
      },
      likesCount: tweet.likesCount,
      likedByMe: false,
    };
    this.publishToAudience(authorId, { type: 'tweet.created', data });
  }

  tweetDeleted(authorId: number, tweetId: number): void {
    this.publishToAudience(authorId, {
      type: 'tweet.deleted',
      data: { id: tweetId },
    });
  }

  /** Reads the author and the absolute like count at publish time (off the request path). */
  likeUpdated(tweetId: number): void {
    if (this.registry.size === 0) return;
    void this.likeLock
      .run(tweetId, async () => {
        const tweet = await this.prisma.tweet.findUnique({
          where: { id: tweetId },
          select: { authorId: true },
        });
        if (!tweet) return;
        const likesCount = await this.prisma.like.count({ where: { tweetId } });
        await this.deliver(tweet.authorId, {
          type: 'like.updated',
          data: { tweetId, likesCount },
        });
      })
      .catch((error: unknown) =>
        this.logger.warn(`like.updated not published: ${String(error)}`),
      );
  }

  private publishToAudience(authorId: number, event: RealtimeEvent): void {
    if (this.registry.size === 0) return;
    this.deliver(authorId, event).catch((error: unknown) =>
      this.logger.warn(`event not published: ${String(error)}`),
    );
  }

  /** Recipients = followers of the author + the author (same visibility as the timeline). */
  private async deliver(authorId: number, event: RealtimeEvent): Promise<void> {
    const followers = await this.prisma.follow.findMany({
      where: { followingId: authorId },
      select: { followerId: true },
    });
    const recipients = new Set<number>([
      authorId,
      ...followers.map((f) => f.followerId),
    ]);
    const frame = JSON.stringify(event);
    for (const connection of this.registry.forUsers(recipients)) {
      try {
        connection.socket.send(frame, (error) => {
          if (error) this.logger.debug(`send failed: ${error.message}`);
        });
      } catch (error) {
        this.logger.debug(`send threw: ${String(error)}`);
      }
    }
  }

  private pingAll(): void {
    for (const connection of this.registry.all()) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      try {
        connection.socket.ping();
      } catch {
        connection.socket.terminate();
      }
    }
  }
}
