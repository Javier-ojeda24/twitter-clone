import { INestApplication, ValidationPipe } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import cookieParser from 'cookie-parser';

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
  // Plain WebSocket (ws) for the real-time gateway on /ws.
  app.useWebSocketAdapter(new WsAdapter(app));
}

/**
 * Number of reverse-proxy hops to trust for `req.ip` (TRUST_PROXY, a positive integer), or undefined
 * when unset/empty. Trusting a proxy that is not there lets clients forge X-Forwarded-For, so an
 * invalid value fails at startup instead of being ignored.
 */
export function parseTrustProxy(env: Record<string, string | undefined> = process.env): number | undefined {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw) {
    return undefined;
  }
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error(`TRUST_PROXY must be a positive integer (number of proxy hops), got "${raw}".`);
  }
  return Number(raw);
}

/** Applies TRUST_PROXY to the Express app (`trust proxy`); does nothing when it is unset/empty. */
export function configureTrustProxy(
  app: { set(name: string, value: unknown): unknown },
  env: Record<string, string | undefined> = process.env,
): void {
  const trustProxy = parseTrustProxy(env);
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }
}
