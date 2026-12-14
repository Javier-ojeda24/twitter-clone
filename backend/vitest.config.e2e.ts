import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // E2E tests never depend on a local .env: they run on an isolated in-memory database.
    env: { DATABASE_URL: ':memory:' },
  },
});
