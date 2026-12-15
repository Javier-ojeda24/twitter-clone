import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  let service: PrismaService;

  beforeAll(async () => {
    const config = {
      getOrThrow: () => ':memory:',
    } as unknown as ConfigService;
    service = new PrismaService(config);
    await service.onModuleInit();
  });

  afterAll(async () => {
    await service.onModuleDestroy();
  });

  it('connects to SQLite through the driver adapter and runs a query', async () => {
    const rows = await service.$queryRaw<{ one: number | bigint }[]>`SELECT 1 AS one`;

    expect(Number(rows[0].one)).toBe(1);
  });
});
