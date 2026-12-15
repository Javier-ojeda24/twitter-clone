import { expect, test, type Page, type Route } from '@playwright/test'
import { crc32, deflateSync } from 'node:zlib'

// S24 image UI, visual checks only. The e2e backend of this worktree has no uploads, so /api and /media are mocked.
// Screenshots go to the git-ignored test-results/ for review.
const WIDTHS = [360, 768, 1280]
const THEMES = ['light', 'dark'] as const

/** A small valid RGB PNG (gradient), generated in code: no binary fixture is committed. */
function makePng(w: number, h: number, rgb: (x: number, y: number) => [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0
    for (let x = 0; x < w; x++) raw.set(rgb(x, y), y * (w * 3 + 1) + 1 + x * 3)
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const PHOTO = makePng(640, 360, (x, y) => [Math.round((x / 640) * 255), 110, Math.round((y / 360) * 255)])
const FACE = makePng(128, 128, (x, y) => [230, Math.round((x / 128) * 200), Math.round((y / 128) * 120)])

const hex = (c: string) => c.repeat(32)
const PHOTO_URL = `/media/${hex('a')}.png`
const FACE_URL = `/media/${hex('b')}.png`
const BROKEN_URL = `/media/${hex('c')}.png`

const base = { bio: 'Compilers and COBOL.', createdAt: '2025-01-15T10:00:00.000Z' }
const me = (avatarUrl: string | null) => ({ id: 1, email: 'ada@example.test', username: 'ada', name: 'Ada Lovelace', ...base, avatarUrl })
const grace = { id: 2, username: 'grace', name: 'Grace Hopper Longname Person', avatarUrl: FACE_URL }
const tweet = (id: number, content: string, over: object = {}) => ({
  id,
  content,
  createdAt: new Date(Date.now() - id * 3_600_000).toISOString(),
  author: grace,
  likesCount: id,
  likedByMe: false,
  imageUrl: null,
  ...over,
})

async function mockBackend(page: Page, state: { avatarUrl: string | null }) {
  await page.route(
    (url) => url.pathname.startsWith('/media/'),
    (route) => (route.request().url().includes(hex('c')) ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'image/png', body: route.request().url().includes(hex('b')) ? FACE : PHOTO })),
  )
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const { pathname } = new URL(route.request().url())
      const key = `${route.request().method()} ${pathname.replace(/^\/api/, '')}`
      if (key === 'GET /auth/me') return json(route, me(state.avatarUrl))
      if (key === 'GET /timeline')
        return json(route, {
          items: [
            tweet(1, 'Look at this gradient, it is a very long caption so that the text wraps on small screens too.', { imageUrl: PHOTO_URL }),
            tweet(2, 'Avatar tweet without an image.'),
            tweet(3, 'Broken image must not break the card.', { imageUrl: BROKEN_URL }),
            tweet(4, 'My own tweet with image.', { author: { id: 1, username: 'ada', name: 'Ada Lovelace', avatarUrl: state.avatarUrl }, imageUrl: PHOTO_URL }),
          ],
          nextCursor: null,
        })
      if (key === 'GET /users/ada') return json(route, { ...me(state.avatarUrl), followersCount: 3, followingCount: 5 })
      if (key === 'PUT /users/me/avatar') {
        state.avatarUrl = FACE_URL
        return json(route, me(FACE_URL))
      }
      if (key === 'DELETE /users/me/avatar') {
        state.avatarUrl = null
        return json(route, me(null))
      }
      return json(route, { message: `unmocked ${key}` }, 599)
    },
  )
}

async function noOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
  expect(scroll, `scrollWidth ${scroll} > clientWidth ${client}`).toBeLessThanOrEqual(client)
}

for (const scheme of THEMES) {
  for (const width of WIDTHS) {
    test.describe(`images ${scheme} ${width}px`, () => {
      test.use({ colorScheme: scheme, viewport: { width, height: 900 } })

      test('compose preview, timeline images and avatars', async ({ page }) => {
        await mockBackend(page, { avatarUrl: FACE_URL })
        await page.goto('/')
        const list = page.getByRole('list', { name: 'Timeline' })
        await expect(list.getByRole('listitem')).toHaveCount(4)
        await expect(list.getByRole('img', { name: /Image attached/ })).toHaveCount(2) // the 404 image of card 3 removed itself
        await expect.poll(() => list.locator('img').evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete))).toBe(true)
        await noOverflow(page)
        await page.screenshot({ path: `test-results/shots/img-timeline-${scheme}-${width}.png`, fullPage: true })

        await page.locator('input[type="file"]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PHOTO })
        await page.getByRole('textbox', { name: 'Tweet text' }).fill('A post with a picture attached')
        await expect(page.getByAltText('Selected image preview')).toBeVisible()
        await page.getByRole('button', { name: 'Add image' }).focus()
        await noOverflow(page)
        await page.screenshot({ path: `test-results/shots/img-compose-${scheme}-${width}.png` })
        await page.locator('input[type="file"]').setInputFiles({ name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
        await expect(page.getByRole('alert')).toHaveText('Unsupported image type')
        await page.screenshot({ path: `test-results/shots/img-compose-error-${scheme}-${width}.png` })
      })

      test('own profile photo controls', async ({ page }) => {
        const state = { avatarUrl: null as string | null }
        await mockBackend(page, state)
        await page.goto('/u/ada')
        await expect(page.getByRole('button', { name: 'Change photo' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
        await noOverflow(page)
        await page.screenshot({ path: `test-results/shots/img-profile-initials-${scheme}-${width}.png` })
        await page.locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: FACE })
        await expect(page.getByRole('button', { name: 'Remove photo' })).toBeVisible()
        await expect(page.locator('article img')).toBeVisible()
        await noOverflow(page)
        await page.screenshot({ path: `test-results/shots/img-profile-photo-${scheme}-${width}.png` })
        await page.getByRole('button', { name: 'Remove photo' }).click()
        await page.getByRole('alertdialog', { name: 'Remove photo?' }).getByRole('button', { name: 'Remove' }).click()
        await expect(page.getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
        await expect(page.locator('article img')).toHaveCount(0)
      })
    })
  }
}
