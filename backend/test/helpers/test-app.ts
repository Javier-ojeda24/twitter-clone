import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { setupApp } from '../../src/app.setup.js';
import { UPLOAD_DIR } from '../../src/media/media.constants.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { createTestDatabase } from './test-database.js';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  /** Temporary directory the app stores uploaded images in. */
  uploadDir: string;
  /** Closes the app and removes the temporary database. */
  close: () => Promise<void>;
}

/** Builds the full Nest app on an isolated, migrated database with app.setup applied. */
export async function createTestApp(): Promise<TestApp> {
  const database = createTestDatabase();
  const uploadDir = mkdtempSync(join(tmpdir(), 'twitter-uploads-'));
  const config = {
    getOrThrow: () => database.url,
    get: () => database.url,
  };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(config)
    .overrideProvider(UPLOAD_DIR)
    .useValue(uploadDir)
    .compile();
  const app = moduleRef.createNestApplication();
  setupApp(app);
  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    uploadDir,
    close: async () => {
      await app.close();
      database.cleanup();
      rmSync(uploadDir, { recursive: true, force: true });
    },
  };
}
