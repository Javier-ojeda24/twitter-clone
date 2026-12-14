import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, TestDatabase } from '../../test/helpers/test-database.js';
import { PrismaService } from './prisma.service.js';

const userData = (overrides: Record<string, unknown> = {}) => ({
  email: 'alice@example.com',
  username: 'Alice_01',
  usernameKey: 'alice_01',
  name: 'Alice',
  passwordHash: 'hash',
  ...overrides,
});

describe('User and Session models', () => {
  let database: TestDatabase;
  let prisma: PrismaService;

  beforeAll(async () => {
    database = createTestDatabase();
    const config = { getOrThrow: () => database.url } as unknown as ConfigService;
    prisma = new PrismaService(config);
    await prisma.onModuleInit();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
    database.cleanup();
  });

  beforeEach(async () => {
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
  });

  it('stores a user with an empty bio by default', async () => {
    const user = await prisma.user.create({ data: userData() });

    expect(user.bio).toBe('');
    expect(user.username).toBe('Alice_01');
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('rejects a second user with the same email', async () => {
    await prisma.user.create({ data: userData() });

    await expect(
      prisma.user.create({
        data: userData({ username: 'bob', usernameKey: 'bob' }),
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.user.count()).toBe(1);
  });

  it('rejects a second user with the same case-insensitive username key', async () => {
    await prisma.user.create({ data: userData() });

    await expect(
      prisma.user.create({
        data: userData({ email: 'other@example.com', username: 'ALICE_01' }),
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.user.count()).toBe(1);
  });

  it('deletes the sessions of a deleted user', async () => {
    const user = await prisma.user.create({ data: userData() });
    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: 'token-hash',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await prisma.user.delete({ where: { id: user.id } });

    expect(await prisma.session.count()).toBe(0);
  });

  it('rejects two sessions with the same token hash', async () => {
    const user = await prisma.user.create({ data: userData() });
    const session = {
      userId: user.id,
      tokenHash: 'same-hash',
      expiresAt: new Date(Date.now() + 60_000),
    };
    await prisma.session.create({ data: session });

    await expect(prisma.session.create({ data: session })).rejects.toMatchObject({
      code: 'P2002',
    });
  });
});
