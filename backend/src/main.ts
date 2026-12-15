import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  setupApp(app);
  // SIGTERM/SIGINT run onModuleDestroy: open WebSockets close with 1001 and the process exits 0
  // (docker stop) instead of being killed with an abnormal 1006 for every client.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
