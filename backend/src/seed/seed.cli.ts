import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SAMPLE_PASSWORD, buildSeedPlan } from './seed.plan.js';
import { SeedSummary, runSeed } from './seed.service.js';

type Env = Record<string, string | undefined>;

export interface SeedContext {
  prisma: PrismaService;
  passwords: Pick<PasswordService, 'hash'>;
  close: () => Promise<void>;
}
export interface SeedCliDeps {
  /** Loads `.env` the same way prisma.config.ts does. */
  loadEnv: () => void;
  createContext: () => SeedContext;
  seed: (prisma: PrismaService, passwords: Pick<PasswordService, 'hash'>) => Promise<SeedSummary>;
  /** True when the database already has at least one user (any user, not only sample ones). */
  hasUsers: (prisma: PrismaService) => Promise<boolean>;
  log: (message: string) => void;
  error: (message: string) => void;
}

/** The seed is a development tool: it must never run against production. */
export function assertNotProduction(env: Env): void {
  if (env.NODE_ENV?.trim().toLowerCase() === 'production') {
    throw new Error(
      'Refusing to run the seed when NODE_ENV=production: it inserts sample users with a public password.',
    );
  }
}

const SAMPLE_LOGINS = 3;

export function formatSummary(summary: SeedSummary, logins: { email: string }[]): string {
  const line = (label: string, c: { created: number; total: number }) =>
    `  ${label}: ${c.total} (${c.created} created)`;
  return [
    'Seed finished.',
    line('users', summary.users),
    line('tweets', summary.tweets),
    line('follows', summary.follows),
    line('likes', summary.likes),
    'Sample logins (email / password):',
    ...logins.map((l) => `  ${l.email} / ${SAMPLE_PASSWORD}`),
  ].join('\n');
}

const defaultDeps: SeedCliDeps = {
  loadEnv: () => {
    if (existsSync('.env')) process.loadEnvFile('.env');
  },
  createContext: () => {
    const prisma = new PrismaService(new ConfigService());
    return { prisma, passwords: new PasswordService(), close: () => prisma.$disconnect() };
  },
  seed: (prisma, passwords) => runSeed(prisma, passwords),
  hasUsers: async (prisma) => (await prisma.user.count()) > 0,
  log: (message) => console.log(message),
  error: (message) => console.error(message),
};

/**
 * Runs the seed and returns the process exit code (0 ok, 1 refused or failed).
 * With SEED_IF_EMPTY=true it seeds only a database without users (first start of the Docker demo)
 * and leaves a database that already has data untouched.
 */
export async function runSeedCli(env: Env = process.env, deps: Partial<SeedCliDeps> = {}): Promise<number> {
  const d = { ...defaultDeps, ...deps };
  try {
    d.loadEnv();
    assertNotProduction(env);
    if (!env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not set. Copy .env.example to .env or export it.');
    }
  } catch (error) {
    d.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  let context: SeedContext | undefined;
  try {
    context = d.createContext();
    if (env.SEED_IF_EMPTY?.trim().toLowerCase() === 'true' && (await d.hasUsers(context.prisma))) {
      d.log('Seed skipped: the database already has users (SEED_IF_EMPTY=true).');
      return 0;
    }
    const summary = await d.seed(context.prisma, context.passwords);
    d.log(formatSummary(summary, buildSeedPlan(new Date()).users.slice(0, SAMPLE_LOGINS)));
    return 0;
  } catch (error) {
    d.error(`Seed failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await context?.close();
  }
}
