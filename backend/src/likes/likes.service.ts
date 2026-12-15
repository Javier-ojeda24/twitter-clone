import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

@Injectable()
export class LikesService {
  private readonly logger = new Logger(LikesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Idempotent and race-safe: a unique violation means the like already exists, and an FK
   * violation means the tweet does not exist (or was deleted while the request was running).
   */
  async like(userId: number, tweetId: number): Promise<void> {
    try {
      await this.prisma.like.create({ data: { userId, tweetId } });
    } catch (error) {
      if (hasCode(error, 'P2002')) {
        return;
      }
      if (hasCode(error, 'P2003')) {
        throw new NotFoundException({ message: 'Tweet not found' });
      }
      throw error;
    }
    // Reached only when a row was really inserted (P2002 returned above).
    this.publish(tweetId);
  }

  /** Idempotent: removing a like that does not exist succeeds, but the tweet itself must exist. */
  async unlike(userId: number, tweetId: number): Promise<void> {
    const tweet = await this.prisma.tweet.findUnique({ where: { id: tweetId }, select: { id: true } });
    if (!tweet) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
    const { count } = await this.prisma.like.deleteMany({ where: { userId, tweetId } });
    if (count > 0) {
      this.publish(tweetId);
    }
  }

  /** Publishing is best effort: it can never make the request fail. */
  private publish(tweetId: number): void {
    try {
      this.realtime.likeUpdated(tweetId);
    } catch (error) {
      this.logger.warn(`realtime publish failed: ${String(error)}`);
    }
  }
}
