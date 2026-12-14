import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { encodeCursor, parseCursor, parseLimit } from '../follows/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface TimelineItem {
  id: number;
  content: string;
  createdAt: Date;
  author: { id: number; username: string; name: string };
  likesCount: number;
  likedByMe: boolean;
}

export interface TimelinePage {
  items: TimelineItem[];
  nextCursor: string | null;
}

/** Raw (unvalidated) query values: validated here, never coerced by the global pipe. */
export interface TimelineQuery {
  cursor?: unknown;
  limit?: unknown;
}

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  /** Tweets by the viewer and by the users the viewer follows, newest first, keyset-paginated. */
  async getTimeline(viewerId: number, query: TimelineQuery): Promise<TimelinePage> {
    const limit = parseLimit(query.limit);
    const cursor = parseCursor(query.cursor);

    const visible: Prisma.TweetWhereInput = {
      OR: [{ authorId: viewerId }, { author: { followers: { some: { followerId: viewerId } } } }],
    };
    const rows = await this.prisma.tweet.findMany({
      where: cursor
        ? {
            AND: [
              visible,
              { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] },
            ],
          }
        : visible,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        content: true,
        createdAt: true,
        author: { select: { id: true, username: true, name: true } },
        // Aggregated in the same query: no per-tweet round trips.
        _count: { select: { likes: true } },
        likes: { where: { userId: viewerId }, select: { id: true } },
      },
    });

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map((row) => ({
        id: row.id,
        content: row.content,
        createdAt: row.createdAt,
        author: { id: row.author.id, username: row.author.username, name: row.author.name },
        likesCount: row._count.likes,
        likedByMe: row.likes.length > 0,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }
}
