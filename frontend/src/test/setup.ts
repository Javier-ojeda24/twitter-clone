import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { installFakeWebSocket } from './fakeWebSocket'

// Deterministic viewport: no media query matches (mobile layout, system theme = light) unless a test stubs matchMedia itself.
// jsdom ships a real WebSocket: replace it so no test ever opens a socket (the real-time tests drive this fake).
beforeEach(() => {
  installFakeWebSocket()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
