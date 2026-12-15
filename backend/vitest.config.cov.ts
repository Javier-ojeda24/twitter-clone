import { defineConfig } from 'vitest/config';

// Coverage runs unit and e2e specs together, so code that only e2e exercises
// (modules, controllers, app setup) is counted.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
    env: { DATABASE_URL: ':memory:' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', 'src/main.ts', 'src/seed/seed.main.ts', 'src/**/*.spec.ts'],
    },
  },
});
