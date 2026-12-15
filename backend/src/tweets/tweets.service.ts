import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { mediaUrl } from '../media/media-url.js';
import { MediaService } from '../media/media.service.js';
import type { UploadedImage } from '../media/uploaded-image.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { CreateTweetDto } from './dto/create-tweet.dto.js';

export interface TweetView {
  id: number;
  content: string;
  createdAt: Date;
  imageUrl: string | null;
  author: { id: number; username: string; name: string; avatarUrl: string | null };
  likesCount: number;
  likedByMe: boolean;
}

@Injectable()
export class TweetsService {
  private readonly logger = new Logger(TweetsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly realtime: RealtimeService,
  ) {}

  /** The author always comes from the session user, never from the request body. */
  async create(authorId: number, dto: CreateTweetDto, image?: UploadedImage): Promise<TweetView> {
    // The DTO is already validated; the file is checked and written only now, and removed if the insert fails.
    const imageFile = image ? await this.media.save(image) : null;
    try {
      const tweet = await this.prisma.tweet.create({
        data: { authorId, content: dto.content, imageFile },
        select: {
          id: true,
          content: true,
          createdAt: true,
          imageFile: true,
          author: { select: { id: true, username: true, name: true, avatarFile: true } },
        },
      });
      // A brand-new tweet has no likes yet.
      const view: TweetView = {
        id: tweet.id,
        content: tweet.content,
        createdAt: tweet.createdAt,
        imageUrl: mediaUrl(tweet.imageFile),
        author: {
          id: tweet.author.id,
          username: tweet.author.username,
          name: tweet.author.name,
          avatarUrl: mediaUrl(tweet.author.avatarFile),
        },
        likesCount: 0,
        likedByMe: false,
      };
      this.publish(() => this.realtime.tweetCreated(authorId, view));
      return view;
    } catch (error) {
      await this.media.remove(imageFile);
      throw error;
    }
  }

  /** Deletes the tweet only when it belongs to `userId`. */
  async remove(userId: number, tweetId: number): Promise<void> {
    const tweet = await this.prisma.tweet.findUnique({
      where: { id: tweetId },
      select: { authorId: true, imageFile: true },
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
    // Only the request that actually deleted the row removes the file.
    await this.media.remove(tweet.imageFile);
    this.publish(() => this.realtime.tweetDeleted(userId, tweetId));
  }

  /** Publishing is best effort: it can never make the request fail. */
  private publish(emit: () => void): void {
    try {
      emit();
    } catch (error) {
      this.logger.warn(`realtime publish failed: ${String(error)}`);
    }
  }
}
