import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { RequestHandler } from 'express';
// No @types/cookie-parser installed (dependency changes are out of scope).
// @ts-expect-error TS7016: untyped module
import cookieParserImport from 'cookie-parser';

const cookieParser = cookieParserImport as () => RequestHandler;

/** Shared HTTP setup used by main.ts and by the e2e tests. */
export function setupApp(app: INestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(cookieParser());
}
