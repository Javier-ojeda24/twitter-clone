import { BadRequestException, Injectable } from '@nestjs/common';
import { parseLimit } from '../follows/pagination.js';
import { mediaUrl } from '../media/media-url.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const MAX_QUERY_LENGTH = 50;

export interface SearchUserItem {
  id: number;
  username: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
}

export interface SearchResult {
  items: SearchUserItem[];
}

/** Raw (unvalidated) query values: validated here, never coerced by the global pipe. */
export interface SearchQuery {
  q?: unknown;
  limit?: unknown;
}

/** Escapes LIKE wildcards and the escape character itself so user text is matched literally. */
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => '\\' + char);

function parseQuery(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new BadRequestException('q is required and must be a single string');
  }
  const q = raw.trim();
  const length = Array.from(q).length; // Unicode code points, so an emoji counts once
  if (length < 1 || length > MAX_QUERY_LENGTH) {
    throw new BadRequestException(`q must be between 1 and ${MAX_QUERY_LENGTH} characters`);
  }
  return q;
}

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Case-insensitive substring match on username or name. Prisma's `contains` does not escape LIKE
   * wildcards, so this uses a parameterised raw query with an explicit ESCAPE character. SQLite LIKE
   * only case-folds ASCII, so accented letters match case-sensitively (documented limitation).
   * Ordering: usernameKey (lowercase username) prefix matches first, then the rest, each by
   * usernameKey (unique, so ties by id never actually occur) and id; the limit applies after ordering.
   */
  async searchUsers(query: SearchQuery): Promise<SearchResult> {
    const q = parseQuery(query.q);
    const limit = parseLimit(query.limit);
    const contains = `%${escapeLike(q)}%`;
    const prefix = `${escapeLike(q.toLowerCase())}%`;

    const rows = await this.prisma.$queryRaw<(Omit<SearchUserItem, 'avatarUrl'> & { avatarFile: string | null })[]>`
      SELECT id, username, name, bio, avatarFile FROM "User"
      WHERE username LIKE ${contains} ESCAPE '\\' OR name LIKE ${contains} ESCAPE '\\'
      ORDER BY CASE WHEN usernameKey LIKE ${prefix} ESCAPE '\\' THEN 0 ELSE 1 END, usernameKey, id
      LIMIT ${limit}`;

    return {
      items: rows.map((row) => ({ id: Number(row.id), username: row.username, name: row.name, bio: row.bio, avatarUrl: mediaUrl(row.avatarFile) })),
    };
  }
}
