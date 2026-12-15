import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRealtimeClient, realtimeUrl } from './lib/realtime'
import { alice, mockApi, type Handler } from './test/api'
import { FakeWebSocket } from './test/fakeWebSocket'
import { confirmDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const bob = { id: 2, username: 'bob', name: 'Bob Roe', avatarUrl: null }
const aliceAuthor = { id: 1, username: 'alice', name: 'Alice Doe', avatarUrl: null }

function tweet(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    content: `tweet number ${id}`,
    createdAt: `2025-02-01T12:00:${String(id).padStart(2, '0')}.000Z`,
    author: bob,
    imageUrl: null,
    likesCount: 0,
    likedByMe: false,
    ...over,
  }
}
const page = (items: unknown[], nextCursor: string | null = null): Handler => ({ status: 200, body: { items, nextCursor } })
const sock = () => FakeWebSocket.instances.at(-1)!
const texts = () =>
  within(screen.getByRole('list', { name: 'Timeline' }))
    .getAllByRole('listitem')
    .map((li) => within(li).getByText(/^tweet number/).textContent)

describe('realtimeUrl', () => {
  it('uses ws on http and wss on https, host included, path /api/ws', () => {
    expect(realtimeUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/api/ws')
    expect(realtimeUrl({ protocol: 'https:', host: 'app.example.com' })).toBe('wss://app.example.com/api/ws')
  })
})

describe('realtime client', () => {
  const make = (over: Partial<Parameters<typeof createRealtimeClient>[0]> = {}) =>
    createRealtimeClient({ url: 'ws://x/api/ws', onFrame: () => {}, onReconnect: () => {}, ...over })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('reconnects with exponential backoff 1s, 2s, 4s ... capped at 30s, and resets after an open', () => {
    const client = make()
    expect(FakeWebSocket.instances).toHaveLength(1)
    const delays = [1000, 2000, 4000, 8000, 16000, 30000, 30000]
    delays.forEach((d, i) => {
      sock().serverClose(1006)
      vi.advanceTimersByTime(d - 1)
      expect(FakeWebSocket.instances).toHaveLength(i + 1)
      vi.advanceTimersByTime(1)
      expect(FakeWebSocket.instances).toHaveLength(i + 2)
    })
    sock().open()
    sock().serverClose(1006)
    vi.advanceTimersByTime(1000)
    expect(FakeWebSocket.instances).toHaveLength(delays.length + 2)
    client.close()
  })

  it('adds jitter but never exceeds the 30s cap', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const client = make()
    sock().serverClose(1006)
    vi.advanceTimersByTime(999)
    expect(FakeWebSocket.instances).toHaveLength(1) // 1s base: the jitter only adds time
    vi.advanceTimersByTime(1000)
    expect(FakeWebSocket.instances).toHaveLength(2)
    for (let i = 0; i < 8; i++) {
      sock().serverClose(1006)
      vi.advanceTimersByTime(30000)
    }
    expect(FakeWebSocket.instances).toHaveLength(10)
    client.close()
  })

  it('calls onReconnect on a re-connect but not on the first connect', () => {
    const onReconnect = vi.fn()
    const client = make({ onReconnect })
    sock().open()
    expect(onReconnect).not.toHaveBeenCalled()
    sock().serverClose(1006)
    vi.advanceTimersByTime(1000)
    sock().open()
    expect(onReconnect).toHaveBeenCalledTimes(1)
    client.close()
  })

  it('does not reconnect after close code 4401', () => {
    const client = make()
    sock().open()
    sock().serverClose(4401)
    vi.advanceTimersByTime(120000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
    client.close()
  })

  it('delivers valid frames and ignores malformed or non-text ones without throwing', () => {
    const onFrame = vi.fn()
    const client = make({ onFrame })
    sock().open()
    for (const bad of ['not json', '[]', 'null', '"x"', '{"type":1,"data":{}}', '{"type":"a"}', '{"type":"a","data":null}']) sock().receive(bad)
    act(() => sock().onmessage?.({ data: new ArrayBuffer(2) }))
    sock().receive({ type: 'tweet.deleted', data: { id: 3 } })
    expect(onFrame).toHaveBeenCalledTimes(1)
    expect(onFrame).toHaveBeenCalledWith({ type: 'tweet.deleted', data: { id: 3 } })
    client.close()
  })

  it('close() stops everything: socket closed, no timers, no reconnect', () => {
    const client = make()
    sock().serverClose(1006)
    expect(vi.getTimerCount()).toBe(1)
    client.close()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(1)

    const c2 = make()
    const s = sock()
    s.open()
    c2.close()
    expect(s.closeCalls).toHaveLength(1)
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('real-time Home timeline', () => {
  let scrollTo: ReturnType<typeof vi.fn>
  beforeEach(() => {
    scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  async function home(items: unknown[] = [tweet(2), tweet(1)], extra: Record<string, Handler> = {}) {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': page(items), ...extra })
    const view = renderApp('/')
    await screen.findByRole('list', { name: 'Timeline' })
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    sock().open()
    return { api, view }
  }

  it('opens one socket on /api/ws while logged in', async () => {
    await home()
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(sock().url).toBe('ws://localhost:3000/api/ws')
  })

  it('opens no socket when logged out', async () => {
    mockApi({ 'GET /auth/me': { status: 401, body: { message: 'no' } } })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Log in' })
    expect(FakeWebSocket.instances).toHaveLength(0)
  })

  it('shows a polite status banner with the count, singular and plural, without inserting the tweet', async () => {
    await home()
    const region = screen.getByRole('status', { name: 'New tweets' })
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(within(region).queryByRole('button')).toBeNull()
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    expect(within(region).getByRole('button', { name: 'Show 1 new tweet' })).toBeInTheDocument()
    sock().receive({ type: 'tweet.created', data: tweet(4) })
    expect(within(region).getByRole('button', { name: 'Show 2 new tweets' })).toBeInTheDocument()
    expect(texts()).toEqual(['tweet number 2', 'tweet number 1'])
  })

  it('caps the banner at 50+', async () => {
    await home()
    for (let i = 10; i < 70; i++) sock().receive({ type: 'tweet.created', data: tweet(i) })
    expect(screen.getByRole('button', { name: 'Show 50+ new tweets' })).toBeInTheDocument()
  })

  it('click prepends pending tweets newest first, scrolls to top and clears the banner', async () => {
    await home()
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    sock().receive({ type: 'tweet.created', data: tweet(5) })
    sock().receive({ type: 'tweet.created', data: tweet(4) })
    await userEvent.click(screen.getByRole('button', { name: 'Show 3 new tweets' }))
    expect(texts()).toEqual(['tweet number 5', 'tweet number 4', 'tweet number 3', 'tweet number 2', 'tweet number 1'])
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull()
  })

  it('dedupes by id: a tweet already in the list or already pending is ignored', async () => {
    await home()
    sock().receive({ type: 'tweet.created', data: tweet(2) })
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull()
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    expect(screen.getByRole('button', { name: 'Show 1 new tweet' })).toBeInTheDocument()
  })

  it('a pending tweet that the composer inserted meanwhile leaves the banner and is not duplicated', async () => {
    await home([tweet(2), tweet(1)], { 'POST /tweets': { status: 201, body: tweet(3, { author: aliceAuthor }) } })
    sock().receive({ type: 'tweet.created', data: tweet(3, { author: aliceAuthor }) })
    await userEvent.type(screen.getByRole('textbox'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(texts()[0]).toBe('tweet number 3'))
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull() // the own insert clears it from the banner
    expect(texts()).toEqual(['tweet number 3', 'tweet number 2', 'tweet number 1'])
  })

  it('tweet.deleted removes the tweet from the list and from the pending banner immediately', async () => {
    await home()
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    sock().receive({ type: 'tweet.created', data: tweet(4) })
    sock().receive({ type: 'tweet.deleted', data: { id: 3 } })
    expect(screen.getByRole('button', { name: 'Show 1 new tweet' })).toBeInTheDocument()
    sock().receive({ type: 'tweet.deleted', data: { id: 2 } })
    expect(texts()).toEqual(['tweet number 1'])
    sock().receive({ type: 'tweet.deleted', data: { id: 4 } })
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull()
  })

  it('like.updated patches only likesCount and keeps likedByMe', async () => {
    await home([tweet(2, { likesCount: 1, likedByMe: true }), tweet(1, { likesCount: 4 })])
    sock().receive({ type: 'like.updated', data: { tweetId: 2, likesCount: 7 } })
    const [first, second] = within(screen.getByRole('list', { name: 'Timeline' })).getAllByRole('listitem')
    expect(within(first).getByRole('button', { pressed: true })).toHaveTextContent('7')
    expect(within(second).getByRole('button', { pressed: false })).toHaveTextContent('4')
  })

  it('the echo of the own tweet is ignored even when it lands between the composer insert and the next render', async () => {
    // The socket frame is delivered from a timer started inside the POST handler: it runs right after the response is
    // processed (the composer insert is queued) and before React has committed it, so itemsRef is still stale.
    await home([tweet(2), tweet(1)], {
      'POST /tweets': () => {
        setTimeout(() => sock().receive({ type: 'tweet.created', data: tweet(3, { author: aliceAuthor }) }), 0)
        return { status: 201, body: tweet(3, { author: aliceAuthor }) }
      },
    })
    await userEvent.type(screen.getByRole('textbox'), 'hello')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(texts()[0]).toBe('tweet number 3'))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull()
    expect(texts()).toEqual(['tweet number 3', 'tweet number 2', 'tweet number 1'])
  })

  it('like.updated is ignored while the own like toggle of that tweet is in flight', async () => {
    let release: () => void = () => {}
    await home([tweet(2, { likesCount: 1 })], {
      'POST /tweets/2/like': () => new Promise((r) => (release = () => r({ status: 204 }))),
    })
    await userEvent.click(screen.getByRole('button', { name: 'Like' }))
    expect(screen.getByRole('button', { name: 'Unlike' })).toHaveTextContent('2')
    sock().receive({ type: 'like.updated', data: { tweetId: 2, likesCount: 9 } })
    expect(screen.getByRole('button', { name: 'Unlike' })).toHaveTextContent('2')
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlike' })).toBeInTheDocument())
    sock().receive({ type: 'like.updated', data: { tweetId: 2, likesCount: 9 } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlike' })).toHaveTextContent('9'))
  })

  it('ignores unknown types and malformed payloads', async () => {
    await home()
    sock().receive({ type: 'nope', data: {} })
    sock().receive({ type: 'tweet.created', data: { id: 'x' } })
    sock().receive({ type: 'tweet.deleted', data: {} })
    sock().receive({ type: 'like.updated', data: { tweetId: 2, likesCount: 'many' } })
    sock().receive('garbage')
    expect(texts()).toEqual(['tweet number 2', 'tweet number 1'])
    expect(screen.queryByRole('button', { name: /new tweet/ })).toBeNull()
  })

  it('does not resync on the first connect', async () => {
    const { api } = await home()
    expect(api.of('GET', '/timeline')).toHaveLength(1)
  })

  it('on re-connect silently reconciles new, deleted and changed counts, without a loading phase, keeping loaded pages', async () => {
    let firstPageCalls = 0
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': ({ url }) => {
        if (url.includes('cursor=')) return { status: 200, body: { items: [tweet(2), tweet(1)], nextCursor: null } }
        const items =
          ++firstPageCalls === 1
            ? [tweet(5), tweet(4), tweet(3)]
            : [tweet(6), tweet(5, { likesCount: 3, likedByMe: true }), tweet(3)] // 6 new, 4 deleted, 5 changed
        return { status: 200, body: { items, nextCursor: 'c1' } }
      },
    })
    renderApp('/')
    await screen.findByRole('list', { name: 'Timeline' })
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    sock().open()
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(texts()).toHaveLength(5))

    vi.useFakeTimers({ shouldAdvanceTime: true })
    sock().serverClose(1006)
    act(() => void vi.advanceTimersByTime(1000))
    expect(FakeWebSocket.instances).toHaveLength(2)
    sock().open()
    expect(screen.queryByRole('status', { name: 'Loading timeline' })).toBeNull()
    await waitFor(() => expect(api.of('GET', '/timeline')).toHaveLength(2)) // first page + the resync (load more has a cursor query)
    await waitFor(() => expect(texts()).toEqual(['tweet number 5', 'tweet number 3', 'tweet number 2', 'tweet number 1']))
    expect(screen.queryByRole('status', { name: 'Loading timeline' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show 1 new tweet' })).toBeInTheDocument()
    const first = within(screen.getByRole('list', { name: 'Timeline' })).getAllByRole('listitem')[0]
    expect(within(first).getByRole('button', { pressed: true })).toHaveTextContent('3')
  })

  it('does not reconnect after 4401', async () => {
    await home()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    sock().serverClose(4401)
    act(() => void vi.advanceTimersByTime(60000))
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans up on unmount: socket closed and no reconnect timer left', async () => {
    const { view } = await home([tweet(1)])
    const open = sock()
    view.unmount()
    expect(open.closeCalls).toHaveLength(1)

    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([tweet(1)]) })
    const again = renderApp('/')
    await screen.findByRole('list', { name: 'Timeline' })
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2))
    vi.useFakeTimers({ shouldAdvanceTime: true })
    sock().serverClose(1006)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    again.unmount()
    expect(vi.getTimerCount()).toBe(0)
    act(() => void vi.advanceTimersByTime(60000))
    expect(FakeWebSocket.instances).toHaveLength(2)
  })

  it('closes the socket on logout and does not reopen it', async () => {
    await home([tweet(1)], { 'POST /auth/logout': { status: 204 } })
    const s = sock()
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    await confirmDialog('Log out?', 'Log out')
    await screen.findByRole('heading', { name: 'Log in' })
    expect(s.closeCalls.length).toBeGreaterThan(0)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('banner stays in the column flow (never fixed/sticky/absolute): the sticky header and bottom bar do not move', async () => {
    await home()
    sock().receive({ type: 'tweet.created', data: tweet(3) })
    const banner = screen.getByRole('button', { name: 'Show 1 new tweet' })
    const region = banner.closest('[role="status"]')!
    for (const el of [banner, region]) expect(el.className).not.toMatch(/\b(fixed|sticky|absolute)\b/)
    expect(banner.className).toMatch(/\bw-full\b/)
    expect(banner.className).toMatch(/\bmin-h-11\b/) // touch target on mobile
  })

  it('regression: first load, load more, optimistic like with rollback and composer prepend still work with the socket present', async () => {
    const { api } = await home([tweet(3), tweet(2)], {
      'GET /timeline': ({ url }) =>
        url.includes('cursor=')
          ? { status: 200, body: { items: [tweet(1)], nextCursor: null } }
          : { status: 200, body: { items: [tweet(3), tweet(2)], nextCursor: 'c1' } },
      'POST /tweets/3/like': { status: 500, body: { message: 'nope' } },
      'POST /tweets': { status: 201, body: tweet(9, { author: aliceAuthor }) },
    })
    expect(texts()).toEqual(['tweet number 3', 'tweet number 2'])
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(texts()).toEqual(['tweet number 3', 'tweet number 2', 'tweet number 1']))
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    const first = within(screen.getByRole('list', { name: 'Timeline' })).getAllByRole('listitem')[0]
    await userEvent.click(within(first).getByRole('button', { name: 'Like' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nope')
    expect(within(first).getByRole('button', { name: 'Like' })).toHaveTextContent('0')
    await userEvent.type(screen.getByRole('textbox'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(texts()[0]).toBe('tweet number 9'))
    expect(api.of('GET', '/timeline')).toHaveLength(1)
  })
})
