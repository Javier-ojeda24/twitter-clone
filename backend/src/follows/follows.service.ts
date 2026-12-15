import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { User } from '../generated/prisma/client.js';
import { mediaUrl } from '../media/media-url.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { encodeCursor, parseCursor, parseLimit } from './pagination.js';

export interface FollowListItem {
  id: number;
  username: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  followedAt: Date;
}

export interface FollowPage {
  items: FollowListItem[];
  nextCursor: string | null;
}

/** Raw (unvalidated) query values: validated here, never coerced by the global pipe. */
export interface FollowListQuery {
  cursor?: unknown;
  limit?: unknown;
}

type Direction = 'followers' | 'following';
type ListedUser = Pick<User, 'id' | 'username' | 'name' | 'bio' | 'avatarFile'>;

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

@Injectable()
export class FollowsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Idempotent and race-safe: a unique violation means the follow already exists. */
  async follow(followerId: number, username: string): Promise<void> {
    const target = await this.resolveTarget(followerId, username);
    try {
      await this.prisma.follow.create({ data: { followerId, followingId: target.id } });
    } catch (error) {
      if (hasCode(error, 'P2002')) {
        return;
      }
      if (hasCode(error, 'P2003')) {
        throw new NotFoundException('User not found');
      }
      throw error;
    }
  }

  async unfollow(followerId: number, username: string): Promise<void> {
    const target = await this.resolveTarget(followerId, username);
    await this.prisma.follow.deleteMany({ where: { followerId, followingId: target.id } });
  }

  listFollowers(username: string, query: FollowListQuery): Promise<FollowPage> {
    return this.list(username, 'followers', query);
  }

  listFollowing(username: string, query: FollowListQuery): Promise<FollowPage> {
    return this.list(username, 'following', query);
  }

  private async findUser(username: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { usernameKey: username.toLowerCase() } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  private async resolveTarget(followerId: number, username: string): Promise<User> {
    const target = await this.findUser(username);
    if (target.id === followerId) {
      throw new BadRequestException('You cannot follow yourself');
    }
    return target;
  }

  private async list(username: string, direction: Direction, query: FollowListQuery): Promise<FollowPage> {
    const limit = parseLimit(query.limit);
    const cursor = parseCursor(query.cursor);
    const owner = await this.findUser(username);

    // Keyset pagination on (createdAt desc, id desc): stable while follows are inserted.
    const ownerFilter = direction === 'followers' ? { followingId: owner.id } : { followerId: owner.id };
    const userSelect = { select: { id: true, username: true, name: true, bio: true, avatarFile: true } } as const;
    const rows = await this.prisma.follow.findMany({
      where: cursor
        ? {
            ...ownerFilter,
            OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }],
          }
        : ownerFilter,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: direction === 'followers' ? { follower: userSelect } : { following: userSelect },
    });

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => {
        const user: ListedUser =
          direction === 'followers' ? (row as { follower: ListedUser }).follower : (row as { following: ListedUser }).following;
        return { id: user.id, username: user.username, name: user.name, bio: user.bio, avatarUrl: mediaUrl(user.avatarFile), followedAt: row.createdAt };
      }),
      nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }
}
