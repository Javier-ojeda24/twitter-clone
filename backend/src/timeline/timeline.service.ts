import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { encodeCursor, parseCursor, parseLimit } from '../follows/pagination.js';
import { mediaUrl } from '../media/media-url.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface TimelineItem {
  id: number;
  content: string;
  createdAt: Date;
  imageUrl: string | null;
  author: { id: number; username: string; name: string; avatarUrl: string | null };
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

// 4-digit years keep text order = time order; toISOString() switches to a signed 6-digit year outside 0000-9999.
const MAX_STORED_MS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
const MIN_STORED_MS = Date.parse('0000-01-01T00:00:00.000Z'); // Date.UTC(0, ...) would mean 1900
/** Re-reads of a page whose tweets were all deleted between the id query and the hydration. */
const MAX_PAGE_RETRIES = 3;

/** Text form Prisma stores for a DateTime in SQLite; years outside 0000-9999 are clamped (no tweet can exist there). */
export function toStoredDateTime(date: Date): string {
  const ms = Math.min(Math.max(date.getTime(), MIN_STORED_MS), MAX_STORED_MS);
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  /** Tweets by the viewer and by the users the viewer follows, newest first, keyset-paginated. */
  async getTimeline(viewerId: number, query: TimelineQuery): Promise<TimelinePage> {
    const limit = parseLimit(query.limit);
    const cursor = parseCursor(query.cursor);
    const authors = Prisma.sql`t."authorId" IN (SELECT "followingId" FROM "Follow" WHERE "followerId" = ${viewerId} UNION SELECT ${viewerId})`;
    return this.loadPage(viewerId, authors, limit, cursor, MAX_PAGE_RETRIES);
  }

  /** Tweets authored by one user (any logged-in viewer): same item shape, order and pagination as the timeline. */
  async getUserTweets(viewerId: number, username: string, query: TimelineQuery): Promise<TimelinePage> {
    const limit = parseLimit(query.limit);
    const cursor = parseCursor(query.cursor);
    const author = await this.prisma.user.findUnique({
      where: { usernameKey: username.toLowerCase() },
      select: { id: true },
    });
    if (!author) {
      throw new NotFoundException('User not found');
    }
    const authors = Prisma.sql`t."authorId" = ${author.id}`;
    return this.loadPage(viewerId, authors, limit, cursor, MAX_PAGE_RETRIES);
  }

  /**
   * The page is read in two steps (ids, then rows), so a tweet deleted in between must neither leak
   * the limit+1 row into the page nor hide that more pages exist: `hasMore` comes from the ids, the
   * extra row is never hydrated, and a page whose tweets all vanished is read again (bounded).
   */
  private async loadPage(
    viewerId: number,
    authors: Prisma.Sql,
    limit: number,
    cursor: ReturnType<typeof parseCursor>,
    retries: number,
  ): Promise<TimelinePage> {
    // Page of ids first: `authorId IN (followed UNION self)` lets SQLite search Tweet by
    // Tweet(authorId, createdAt) (cost ~ the viewer's own tweets) instead of walking every tweet
    // newest-first (cost ~ all tweets). Prisma cannot express the UNION subquery, hence raw SQL.
    // Prisma (better-sqlite3 adapter) stores DateTime as fixed-width UTC text with milliseconds,
    // "2026-12-01T12:00:00.000+00:00" (NOT the "Z" form of toISOString()), so the cursor is bound in
    // that exact form: text order then equals time order.
    const storedDate = cursor ? toStoredDateTime(cursor.createdAt) : '';
    const after = cursor
      ? Prisma.sql`AND (t."createdAt" < ${storedDate}
          OR (t."createdAt" = ${storedDate} AND t."id" < ${cursor.id}))`
      : Prisma.empty;
    const idRows = await this.prisma.$queryRaw<{ id: number | bigint }[]>(Prisma.sql`
      SELECT t."id" AS id FROM "Tweet" t
      WHERE ${authors}
      ${after}
      ORDER BY t."createdAt" DESC, t."id" DESC
      LIMIT ${limit + 1}`);
    const allIds = idRows.map((row) => Number(row.id));
    const hasMore = allIds.length > limit;
    const pageIds = allIds.slice(0, limit);

    const loaded = await this.prisma.tweet.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true,
        content: true,
        createdAt: true,
        imageFile: true,
        author: { select: { id: true, username: true, name: true, avatarFile: true } },
        // Aggregated in the same query: no per-tweet round trips.
        _count: { select: { likes: true } },
        likes: { where: { userId: viewerId }, select: { id: true } },
      },
    });
    const byId = new Map(loaded.map((row) => [row.id, row]));
    // A tweet deleted between the two queries simply drops out of the page.
    const items = pageIds.flatMap((id) => byId.get(id) ?? []);
    if (items.length === 0 && pageIds.length > 0 && retries > 0) {
      return this.loadPage(viewerId, authors, limit, cursor, retries - 1);
    }

    const last = items[items.length - 1];
    return {
      items: items.map((row) => ({
        id: row.id,
        content: row.content,
        createdAt: row.createdAt,
        imageUrl: mediaUrl(row.imageFile),
        author: {
          id: row.author.id,
          username: row.author.username,
          name: row.author.name,
          avatarUrl: mediaUrl(row.author.avatarFile),
        },
        likesCount: row._count.likes,
        likedByMe: row.likes.length > 0,
      })),
      nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }
}
