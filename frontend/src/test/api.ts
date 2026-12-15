import { vi } from 'vitest'

export const alice = {
  id: 1,
  email: 'alice@example.com',
  username: 'alice',
  name: 'Alice Doe',
  bio: 'Hello there',
  createdAt: '2025-01-15T10:00:00.000Z',
}

/** Home loads GET /timeline: an empty first page for tests that are not about the timeline. */
export const emptyTimeline = { status: 200, body: { items: [], nextCursor: null } }

export type Reply = { status: number; body?: unknown }
export type Handler = Reply | ((req: { body: any; url: string }) => Reply | Promise<Reply>)

/** Mocks global fetch (the network boundary). Keys are "METHOD /path" without the /api prefix. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; init: RequestInit; body: any }[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    const path = url.replace(/^\/api/, '')
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, init, body })
    const handler = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`]
    if (!handler) return new Response(JSON.stringify({ message: 'unmocked ' + method + ' ' + url }), { status: 599 })
    const reply = typeof handler === 'function' ? await handler({ body, url }) : handler
    const noBody = reply.status === 204 || reply.body === undefined
    return new Response(noBody ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: noBody ? {} : { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fn)
  return {
    calls,
    of: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path),
  }
}
