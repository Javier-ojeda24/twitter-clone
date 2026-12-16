import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { parseTrustProxy, setupApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  setupApp(app);
  // Behind nginx every request comes from the proxy address; trusting its hops makes req.ip the
  // real client, which the login rate limiter keys on. Off unless TRUST_PROXY is set.
  const trustProxy = parseTrustProxy();
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }
  // SIGTERM/SIGINT run onModuleDestroy: open WebSockets close with 1001 and the process exits 0
  // (docker stop) instead of being killed with an abnormal 1006 for every client.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
