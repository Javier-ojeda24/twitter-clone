import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTweetDto } from './dto/create-tweet.dto.js';

export interface TweetView {
  id: number;
  content: string;
  createdAt: Date;
  author: { id: number; username: string; name: string };
  likesCount: number;
  likedByMe: boolean;
}

@Injectable()
export class TweetsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The author always comes from the session user, never from the request body. */
  async create(authorId: number, dto: CreateTweetDto): Promise<TweetView> {
    const tweet = await this.prisma.tweet.create({
      data: { authorId, content: dto.content },
      select: {
        id: true,
        content: true,
        createdAt: true,
        author: { select: { id: true, username: true, name: true } },
      },
    });
    // A brand-new tweet has no likes yet.
    return { ...tweet, likesCount: 0, likedByMe: false };
  }

  /** Deletes the tweet only when it belongs to `userId`. */
  async remove(userId: number, tweetId: number): Promise<void> {
    const tweet = await this.prisma.tweet.findUnique({
      where: { id: tweetId },
      select: { authorId: true },
    });
    if (!tweet) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
    if (tweet.authorId !== userId) {
      throw new ForbiddenException({
        message: 'You can only delete your own tweets',
      });
    }
    // Conditional delete: if a concurrent request already removed the row, count is 0
    // (deleteMany never throws on a missing row) and we answer 404 instead of a 500.
    const { count } = await this.prisma.tweet.deleteMany({
      where: { id: tweetId, authorId: userId },
    });
    if (count === 0) {
      throw new NotFoundException({ message: 'Tweet not found' });
    }
  }
}
