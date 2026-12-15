import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Same-origin /api/* in dev, forwarded to the Nest backend (default port 3000, see backend/src/main.ts)
    // with the /api prefix stripped. The HttpOnly `sid` cookie therefore stays first-party.
    proxy: {
      '/api': {
        target: process.env.BACKEND_URL ?? 'http://localhost:3000',
        changeOrigin: true,
        // Real-time WebSocket (S25): /api/ws is forwarded as an Upgrade to the backend /ws.
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        // changeOrigin rewrites Host to the backend, but the backend checks the browser Origin
        // against X-Forwarded-Host / Host: pass the browser's own host:port (same as nginx).
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            if (req.headers.host) proxyReq.setHeader('X-Forwarded-Host', req.headers.host)
          })
          proxy.on('proxyReqWs', (proxyReq, req) => {
            if (req.headers.host) proxyReq.setHeader('X-Forwarded-Host', req.headers.host)
          })
        },
      },
      // Uploaded images (S24) are served by the backend under /media/<name>: same origin, prefix kept (no rewrite).
      '/media': {
        target: process.env.BACKEND_URL ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    // Playwright specs live in e2e/ and run with `pnpm test:e2e`.
    exclude: [...configDefaults.exclude, 'e2e/**'],
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
    },
  },
})
