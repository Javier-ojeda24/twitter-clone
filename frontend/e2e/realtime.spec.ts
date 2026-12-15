import { expect, test, type Browser, type Page, type TestInfo, type WebSocketRoute } from '@playwright/test'
import { confirmDelete, followViaApi, logOut, signIn, uniqueUser } from './helpers'

// S25: real-time timeline over ONE WebSocket per tab (/api/ws), against the real backend. Every actor lives in its own
// browser context (own cookie jar), so A, B and the stranger C are really three different sessions.

async function actor(browser: Browser, baseURL: string | undefined, info: TestInfo, label: string) {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  const user = uniqueUser(info, label)
  await signIn(page, user)
  return { context, page, user }
}

type Sockets = { alive: () => Promise<number>; created: () => Promise<number> }

// The live region is always mounted (empty when nothing is pending): the banner is its button.
const banner = (page: Page) => page.getByRole('status', { name: 'New tweets' }).getByRole('button')
const showOne = (page: Page) => page.getByRole('button', { name: 'Show 1 new tweet', exact: true })
const list = (page: Page) => page.getByRole('list', { name: 'Timeline' })
const tweetIn = (page: Page, text: string) => list(page).getByRole('listitem').filter({ hasText: text })

async function compose(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Tweet text' }).fill(text)
  await page.getByRole('button', { name: 'Post' }).click()
  await expect(tweetIn(page, text)).toBeVisible()
}

/**
 * Tracks every /api/ws WebSocket the page constructs, from inside the page (readyState is the ground truth: Playwright never
 * reports a close for the StrictMode throwaway socket that React closes while it is still CONNECTING). Takes effect on the
 * next navigation, so call connect() afterwards.
 */
function trackSockets(page: Page): Sockets {
  void page.addInitScript(() => {
    const w = window as unknown as { __ws: WebSocket[] }
    w.__ws = []
    const Native = window.WebSocket
    window.WebSocket = new Proxy(Native, {
      construct(target, args: [string | URL, (string | string[])?]) {
        const ws = new target(...args)
        if (String(args[0]).includes('/api/ws')) w.__ws.push(ws)
        return ws
      },
    })
  })
  return {
    // CONNECTING (0) or OPEN (1)
    alive: () => page.evaluate(() => (window as unknown as { __ws: WebSocket[] }).__ws.filter((s) => s.readyState <= 1).length),
    created: () => page.evaluate(() => (window as unknown as { __ws: WebSocket[] }).__ws.length),
  }
}

/** Reload so the page opens a (tracked) socket, then wait until it is open: the server only pushes to finished handshakes. */
async function connect(page: Page, state: Sockets) {
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect.poll(() => state.alive(), { message: 'websocket open' }).toBe(1)
}

test.describe('real-time timeline (S25)', () => {
  test('follower sees a banner, not the tweet; clicking inserts it; the author gets no banner for their own tweet', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'rta')
    const b = await actor(browser, baseURL, info, 'rtb')
    const sockA = trackSockets(a.page)
    const sockB = trackSockets(b.page)
    try {
      await followViaApi(b.page.request, a.user.username)
      await connect(a.page, sockA)
      await connect(b.page, sockB)

      const text = `live hello ${a.user.username}`
      await compose(a.page, text)

      await expect(showOne(b.page)).toBeVisible()
      await expect(banner(b.page)).toBeVisible()
      await expect(tweetIn(b.page, text)).toHaveCount(0)

      await showOne(b.page).click()
      await expect(tweetIn(b.page, text)).toHaveCount(1)
      await expect(list(b.page).getByRole('listitem').first()).toContainText(text)
      await expect(banner(b.page)).toHaveCount(0)

      // Dedupe: the author's own composer insert is not announced again by the echo of the event.
      // B receiving the event is the positive control: A's socket got the same fan-out.
      await expect(tweetIn(a.page, text)).toHaveCount(1)
      await expect(banner(a.page)).toHaveCount(0)
      await expect(a.page.getByRole('button', { name: /^Show \d+\+? new tweets?$/ })).toHaveCount(0)
    } finally {
      await a.context.close()
      await b.context.close()
    }
  })

  test('a stranger who does not follow the author never sees a banner', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'sta')
    const b = await actor(browser, baseURL, info, 'stb')
    const c = await actor(browser, baseURL, info, 'stc')
    const sockB = trackSockets(b.page)
    const sockC = trackSockets(c.page)
    try {
      await followViaApi(b.page.request, a.user.username)
      await connect(b.page, sockB)
      await connect(c.page, sockC)

      const text = `for followers only ${a.user.username}`
      await compose(a.page, text)

      // B (follower) is the positive control: the same fan-out that reached B would have reached C
      await expect(showOne(b.page)).toBeVisible()
      await expect(banner(c.page)).toHaveCount(0)
      await expect(c.page.getByText(text)).toHaveCount(0)
      expect(await sockC.alive()).toBe(1)
    } finally {
      await a.context.close()
      await b.context.close()
      await c.context.close()
    }
  })

  test('live like count reaches the follower without reload and keeps the follower own like state', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'lka')
    const b = await actor(browser, baseURL, info, 'lkb')
    const sockB = trackSockets(b.page)
    try {
      await followViaApi(b.page.request, a.user.username)
      await connect(b.page, sockB)

      const text = `like me ${a.user.username}`
      await compose(a.page, text)
      await showOne(b.page).click()
      await expect(tweetIn(b.page, text)).toBeVisible()

      const likeB = tweetIn(b.page, text).getByRole('button', { name: 'Like', exact: true })
      await expect(likeB).toHaveText('0')
      await expect(likeB).toHaveAttribute('aria-pressed', 'false')

      await tweetIn(a.page, text).getByRole('button', { name: 'Like', exact: true }).click()
      await expect(tweetIn(a.page, text).getByRole('button', { name: 'Unlike', exact: true })).toHaveText('1')

      // B: counter updated live, own state untouched (still "Like", not pressed)
      await expect(likeB).toHaveText('1')
      await expect(likeB).toHaveAttribute('aria-pressed', 'false')

      // And back down on unlike
      await tweetIn(a.page, text).getByRole('button', { name: 'Unlike', exact: true }).click()
      await expect(likeB).toHaveText('0')
      await expect(likeB).toHaveAttribute('aria-pressed', 'false')
    } finally {
      await a.context.close()
      await b.context.close()
    }
  })

  test('a deleted tweet disappears from the follower list and from the pending banner without reload', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'dla')
    const b = await actor(browser, baseURL, info, 'dlb')
    const sockB = trackSockets(b.page)
    try {
      await followViaApi(b.page.request, a.user.username)
      await connect(b.page, sockB)

      const first = `delete me first ${a.user.username}`
      const second = `delete me pending ${a.user.username}`
      await compose(a.page, first)
      await showOne(b.page).click()
      await expect(tweetIn(b.page, first)).toBeVisible()

      // Second tweet stays pending behind the banner
      await compose(a.page, second)
      await expect(showOne(b.page)).toBeVisible()

      // Delete the one already in B's list
      await tweetIn(a.page, first).getByRole('button', { name: 'Delete tweet' }).click()
      await confirmDelete(a.page)
      await expect(tweetIn(a.page, first)).toHaveCount(0)
      await expect(tweetIn(b.page, first)).toHaveCount(0)
      await expect(showOne(b.page)).toBeVisible()

      // Delete the pending one: the banner goes away and the tweet never shows up
      await tweetIn(a.page, second).getByRole('button', { name: 'Delete tweet' }).click()
      await confirmDelete(a.page)
      await expect(banner(b.page)).toHaveCount(0)
      await expect(b.page.getByText(second)).toHaveCount(0)
    } finally {
      await a.context.close()
      await b.context.close()
    }
  })

  test('reconnect: a tweet posted while the follower was disconnected arrives by silent resync, without a loading state', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'rca')
    const b = await actor(browser, baseURL, info, 'rcb')
    try {
      // Proxy B's socket to the real server so the test can drop it, and refuse the reconnects until told otherwise.
      let attempts = 0
      let blocking = false
      let live: WebSocketRoute | undefined
      await b.page.routeWebSocket('**/api/ws', (ws) => {
        attempts += 1
        if (blocking) {
          void ws.close({ code: 1011, reason: 'e2e: blocked' })
          return
        }
        ws.connectToServer()
        live = ws
      })
      await followViaApi(b.page.request, a.user.username)
      await b.page.reload()
      await expect(b.page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await expect(b.page.getByRole('status', { name: 'Loading timeline' })).toHaveCount(0) // initial load finished
      await expect.poll(() => live !== undefined, { message: 'first socket proxied' }).toBe(true)

      // From now on any "Loading timeline" skeleton is a regression (a resync must be silent)
      await b.page.evaluate(() => {
        const w = window as unknown as { __sawLoading: boolean }
        w.__sawLoading = false
        const check = () => {
          if (document.querySelector('[aria-label="Loading timeline"]')) w.__sawLoading = true
        }
        new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true })
        check()
      })

      const before = `before the drop ${a.user.username}`
      await compose(a.page, before)
      await showOne(b.page).click()
      await expect(tweetIn(b.page, before)).toBeVisible()

      // Drop the connection and keep B disconnected
      blocking = true
      const attemptsAtDrop = attempts
      await live!.close({ code: 1006, reason: 'e2e: drop' })
      await expect.poll(() => attempts, { message: 'client tried to reconnect', timeout: 15_000 }).toBeGreaterThan(attemptsAtDrop)

      const missed = `posted while B was offline ${a.user.username}`
      await compose(a.page, missed)
      await expect(b.page.getByText(missed)).toHaveCount(0)

      // Let the next reconnect through: the resync must surface the missed tweet in the banner
      blocking = false
      await expect(showOne(b.page)).toBeVisible({ timeout: 30_000 })
      await expect(tweetIn(b.page, missed)).toHaveCount(0)
      await expect(tweetIn(b.page, before)).toBeVisible() // loaded page kept
      expect(await b.page.evaluate(() => (window as unknown as { __sawLoading: boolean }).__sawLoading)).toBe(false)

      await showOne(b.page).click()
      await expect(tweetIn(b.page, missed)).toBeVisible()
      await expect(list(b.page).getByRole('listitem').first()).toContainText(missed)

      // The new connection is a live one again
      await compose(a.page, `after the reconnect ${a.user.username}`)
      await expect(showOne(b.page)).toBeVisible()
    } finally {
      await a.context.close()
      await b.context.close()
    }
  })

  test('logout closes the socket: no further banner and no reconnect storm', async ({ browser, baseURL }, info) => {
    const a = await actor(browser, baseURL, info, 'loa')
    const b = await actor(browser, baseURL, info, 'lob')
    const sockB = trackSockets(b.page)
    try {
      await followViaApi(b.page.request, a.user.username)
      await connect(b.page, sockB)

      await logOut(b.page)
      await expect(b.page).toHaveURL(/\/login/)
      await expect.poll(() => sockB.alive(), { message: 'socket closed on logout' }).toBe(0)
      const createdAtLogout = await sockB.created()

      const text = `after logout ${a.user.username}`
      await compose(a.page, text)

      // Negative assertion: there is nothing to wait FOR, so observe a bounded window (> the 1 s first backoff step).
      await b.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 3_000)))
      expect(await sockB.created()).toBe(createdAtLogout)
      expect(createdAtLogout).toBeLessThanOrEqual(3)
      expect(await sockB.alive()).toBe(0)
      await expect(banner(b.page)).toHaveCount(0)
      await expect(b.page.getByText(text)).toHaveCount(0)
    } finally {
      await a.context.close()
      await b.context.close()
    }
  })
})
