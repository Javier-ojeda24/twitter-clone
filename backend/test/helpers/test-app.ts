import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { setupApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { createTestDatabase } from './test-database.js';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  /** Closes the app and removes the temporary database. */
  close: () => Promise<void>;
}

/** Builds the full Nest app on an isolated, migrated database with app.setup applied. */
export async function createTestApp(): Promise<TestApp> {
  const database = createTestDatabase();
  const config = {
    getOrThrow: () => database.url,
    get: () => database.url,
  };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication();
  setupApp(app);
  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    close: async () => {
      await app.close();
      database.cleanup();
    },
  };
}
