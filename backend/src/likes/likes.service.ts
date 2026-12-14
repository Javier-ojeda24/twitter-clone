import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

@Injectable()
export class LikesService {
  constructor(private readonly prisma: PrismaService) {}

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
  }

  /** Idempotent: removing a like that does not exist succeeds, but the tweet itself must exist. */
  async unlike(userId: number, tweetId: number): Promise<void> {
    const tweet = await this.prisma.tweet.findUnique({ where: { id: tweetId }, select: { id: true } });
    if (!tweet) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
    await this.prisma.like.deleteMany({ where: { userId, tweetId } });
  }
}
