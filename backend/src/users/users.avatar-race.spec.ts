import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaService } from '../media/media.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

const PNG = (fill: number) =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, fill)]);
const yieldToLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/** In-memory user row whose reads and writes yield to the event loop, so requests interleave. */
function fakePrisma() {
  const row = {
    id: 1, email: 'a@example.com', username: 'ana', name: 'Ana', bio: '', avatarFile: null as string | null,
    createdAt: new Date(), updatedAt: new Date(), passwordHash: 'x', usernameKey: 'ana',
  };
  const user = {
    findUniqueOrThrow: async () => {
      const snapshot = { ...row };
      await yieldToLoop();
      return snapshot;
    },
    update: async ({ data }: { data: { avatarFile: string | null } }) => {
      await yieldToLoop();
      row.avatarFile = data.avatarFile;
      return { ...row };
    },
  };
  return { row, prisma: { user } as unknown as PrismaService };
}

describe('UsersService avatar concurrency', () => {
  let dir: string;
  let media: MediaService;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'avatar-race-'));
    media = new MediaService(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('concurrent PUTs for one user leave exactly the file the row points at', async () => {
    const { row, prisma } = fakePrisma();
    const users = new UsersService(prisma, media);
    await Promise.all([1, 2, 3, 4].map((n) => users.setAvatar(1, { buffer: PNG(n), size: 24 })));
    expect(row.avatarFile).not.toBeNull();
    expect(readdirSync(dir)).toEqual([row.avatarFile]);
  });

  it('a concurrent PUT and DELETE never leaves an unreferenced file', async () => {
    const { row, prisma } = fakePrisma();
    const users = new UsersService(prisma, media);
    await users.setAvatar(1, { buffer: PNG(9), size: 24 });
    await Promise.all([
      users.setAvatar(1, { buffer: PNG(1), size: 24 }),
      users.removeAvatar(1),
      users.setAvatar(1, { buffer: PNG(2), size: 24 }),
    ]);
    expect(readdirSync(dir)).toEqual(row.avatarFile ? [row.avatarFile] : []);
  });
});
