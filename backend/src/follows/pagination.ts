import { BadRequestException } from '@nestjs/common';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
const MAX_ID = 2 ** 31 - 1; // Prisma Int
const MAX_DATE_MS = 8.64e15; // largest valid JS Date

export interface Cursor {
  createdAt: Date;
  id: number;
}

/** Strict decimal integer in [1, MAX_LIMIT]; anything else (even '05', '1e1', '5abc') is a 400. */
export function parseLimit(raw: unknown): number {
  if (raw === undefined) {
    return DEFAULT_LIMIT;
  }
  if (typeof raw !== 'string' || !/^[1-9]\d{0,2}$/.test(raw) || Number(raw) > MAX_LIMIT) {
    throw new BadRequestException(`limit must be an integer between 1 and ${MAX_LIMIT}`);
  }
  return Number(raw);
}

/** Opaque cursor: base64url of "<createdAt ms>.<follow id>", the sort key of the last item. */
export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(`${cursor.createdAt.getTime()}.${cursor.id}`).toString('base64url');
}

export function parseCursor(raw: unknown): Cursor | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const invalid = () => new BadRequestException('Invalid cursor');
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw invalid();
  }
  const match = /^(0|[1-9]\d{0,15})\.([1-9]\d{0,9})$/.exec(Buffer.from(raw, 'base64url').toString('utf8'));
  if (!match) {
    throw invalid();
  }
  const ms = Number(match[1]);
  const id = Number(match[2]);
  if (ms > MAX_DATE_MS || id > MAX_ID) {
    throw invalid();
  }
  const cursor = { createdAt: new Date(ms), id };
  // Reject non-canonical encodings so every cursor has exactly one valid spelling.
  if (encodeCursor(cursor) !== raw) {
    throw invalid();
  }
  return cursor;
}
