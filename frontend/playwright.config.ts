import { defineConfig } from '@playwright/test'

// Fixed ports, hermetic run: a real NestJS backend on a fresh temp SQLite DB + the Vite dev server proxying to it.
const BACKEND_PORT = 4501
const FRONTEND_PORT = 4500

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Every test registers its own unique users, so tests are independent and can share one DB in parallel.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${FRONTEND_PORT}`,
    // System Chrome: no browser download needed.
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node e2e/start-backend.mjs',
      env: { E2E_BACKEND_PORT: String(BACKEND_PORT) },
      url: `http://127.0.0.1:${BACKEND_PORT}/`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      // --bypass-lock: a dev server on another port (e.g. 5173) must not block the hermetic e2e server
      command: `pnpm exec vite --host 127.0.0.1 --port ${FRONTEND_PORT} --strictPort --bypass-lock`,
      env: { BACKEND_URL: `http://127.0.0.1:${BACKEND_PORT}` },
      url: `http://127.0.0.1:${FRONTEND_PORT}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
