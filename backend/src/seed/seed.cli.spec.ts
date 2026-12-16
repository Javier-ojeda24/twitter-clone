import { describe, expect, it, vi } from 'vitest';
import { assertNotProduction, formatSummary, runSeedCli } from './seed.cli.js';
import { SAMPLE_PASSWORD } from './seed.plan.js';

const summary = {
  users: { created: 14, total: 14 },
  tweets: { created: 70, total: 70 },
  follows: { created: 40, total: 40 },
  likes: { created: 150, total: 150 },
};

describe('assertNotProduction', () => {
  it('throws a clear message when NODE_ENV=production', () => {
    expect(() => assertNotProduction({ NODE_ENV: 'production' })).toThrow(
      'Refusing to run the seed when NODE_ENV=production',
    );
  });

  it.each(['Production', 'PRODUCTION', ' production ', 'production\n'])(
    'refuses NODE_ENV=%j regardless of case and surrounding whitespace',
    (value) => {
      expect(() => assertNotProduction({ NODE_ENV: value })).toThrow(
        'Refusing to run the seed when NODE_ENV=production',
      );
    },
  );

  it.each([undefined, '', 'development', 'test', 'prod'])('allows NODE_ENV=%j', (value) => {
    expect(() => assertNotProduction({ NODE_ENV: value })).not.toThrow();
  });
});

describe('formatSummary', () => {
  it('prints counts and the sample logins', () => {
    const text = formatSummary(summary, [{ email: 'ana@example.com' }]);
    expect(text).toContain('users: 14 (14 created)');
    expect(text).toContain('tweets: 70 (70 created)');
    expect(text).toContain('follows: 40 (40 created)');
    expect(text).toContain('likes: 150 (150 created)');
    expect(text).toContain(`ana@example.com / ${SAMPLE_PASSWORD}`);
  });
});

describe('runSeedCli', () => {
  const makeDeps = () => {
    const close = vi.fn(async () => {});
    return {
      loadEnv: vi.fn(),
      createContext: vi.fn(() => ({
        prisma: {} as never,
        passwords: { hash: async () => 'h' },
        close,
      })),
      seed: vi.fn(async () => summary),
      log: vi.fn(),
      error: vi.fn(),
      close,
    };
  };

  it('refuses in production: exit code 1, message, no database access', async () => {
    const deps = makeDeps();

    const code = await runSeedCli({ NODE_ENV: 'production', DATABASE_URL: 'file:x.db' }, deps);

    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(expect.stringContaining('NODE_ENV=production'));
    expect(deps.createContext).not.toHaveBeenCalled();
    expect(deps.seed).not.toHaveBeenCalled();
    expect(deps.log).not.toHaveBeenCalled();
  });

  it('checks NODE_ENV after the env file is loaded', async () => {
    const env: Record<string, string | undefined> = { DATABASE_URL: 'file:x.db' };
    const deps = makeDeps();
    deps.loadEnv.mockImplementation(() => {
      env.NODE_ENV = 'production';
    });

    expect(await runSeedCli(env, deps)).toBe(1);
    expect(deps.seed).not.toHaveBeenCalled();
  });

  it('fails with exit code 1 when DATABASE_URL is missing', async () => {
    const deps = makeDeps();

    const code = await runSeedCli({}, deps);

    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(expect.stringContaining('DATABASE_URL'));
    expect(deps.seed).not.toHaveBeenCalled();
  });

  it('seeds, prints the summary, closes the connection and returns 0', async () => {
    const deps = makeDeps();

    const code = await runSeedCli({ DATABASE_URL: 'file:x.db' }, deps);

    expect(code).toBe(0);
    expect(deps.seed).toHaveBeenCalledTimes(1);
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('users: 14 (14 created)'));
    expect(deps.close).toHaveBeenCalledTimes(1);
  });

  it('reports a seeding failure with exit code 1 and still closes the connection', async () => {
    const deps = makeDeps();
    deps.seed.mockRejectedValue(new Error('boom'));

    const code = await runSeedCli({ DATABASE_URL: 'file:x.db' }, deps);

    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(deps.close).toHaveBeenCalledTimes(1);
  });
});

describe('runSeedCli with SEED_IF_EMPTY', () => {
  const makeDeps = (hasUsers: boolean) => ({
    loadEnv: vi.fn(),
    createContext: vi.fn(() => ({
      prisma: {} as never,
      passwords: { hash: async () => 'h' },
      close: vi.fn(async () => {}),
    })),
    seed: vi.fn(async () => summary),
    hasUsers: vi.fn(async () => hasUsers),
    log: vi.fn(),
    error: vi.fn(),
  });
  const env = { DATABASE_URL: 'file:x.db', SEED_IF_EMPTY: 'true' };

  it('seeds an empty database', async () => {
    const deps = makeDeps(false);
    expect(await runSeedCli(env, deps)).toBe(0);
    expect(deps.seed).toHaveBeenCalledTimes(1);
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('Seed finished.'));
  });

  it('leaves a database that already has users untouched, exit code 0', async () => {
    const deps = makeDeps(true);
    expect(await runSeedCli(env, deps)).toBe(0);
    expect(deps.seed).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining('Seed skipped'));
  });

  it('does not even look at the data without SEED_IF_EMPTY (previous behavior: always seed)', async () => {
    const deps = makeDeps(true);
    expect(await runSeedCli({ DATABASE_URL: 'file:x.db' }, deps)).toBe(0);
    expect(deps.hasUsers).not.toHaveBeenCalled();
    expect(deps.seed).toHaveBeenCalledTimes(1);
  });

  it('still refuses NODE_ENV=production before touching the database', async () => {
    const deps = makeDeps(false);
    expect(await runSeedCli({ ...env, NODE_ENV: 'production' }, deps)).toBe(1);
    expect(deps.createContext).not.toHaveBeenCalled();
  });
});
