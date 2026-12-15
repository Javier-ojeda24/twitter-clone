import { expect, test, type Page, type Request } from '@playwright/test'
import { crc32, deflateSync } from 'node:zlib'
import { apiSession, confirm, confirmDelete, followViaApi, signIn, uniqueUser } from './helpers'

// S24 image uploads against the REAL backend (no mocks). Covers S24 (a) multipart tweet, (b) avatar PUT/DELETE, (c) imageUrl/avatarUrl
// fields, (d) /media serving (200, content type), (e) content-based validation (415) + client pre-validation, (f) file deleted with
// the tweet; T9c: compose attach+preview, tweet image, avatar everywhere + initials fallback, own-profile change/remove photo.

/** A tiny valid RGB PNG generated in code: no binary fixture is committed. */
function makePng(w: number, h: number, rgb: [number, number, number]): Buffer {
  const stride = w * 3 + 1
  const raw = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * stride + 1 + x * 3)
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
const PNG = makePng(2, 2, [200, 40, 40])
const AVATAR_PNG = makePng(8, 8, [30, 120, 220])
// Tiny decodable 1x1 JPEG and lossless WebP (well-known minimal files, base64)
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
)
const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64')
const NOT_AN_IMAGE = Buffer.from('this is plain text, not an image at all')
const TOO_BIG = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)]) // PNG-headed, 5 MiB + 1 byte

const LIST = 'Timeline'
const timeline = (page: Page) => page.getByRole('list', { name: LIST })
const fileInput = (page: Page) => page.locator('input[type="file"]').first()
const isUpload = (r: Request) => ['POST', 'PUT'].includes(r.method()) && /\/api\/(tweets|users\/me\/avatar)$/.test(new URL(r.url()).pathname)

/** Attach a file, type text, post, and return the /media response the browser got for the tweet image. */
async function postWithImage(page: Page, text: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await fileInput(page).setInputFiles(file)
  await expect(page.getByAltText('Selected image preview')).toBeVisible()
  await page.getByRole('textbox', { name: 'Tweet text' }).fill(text)
  const media = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith('/media/'))
  await page.getByRole('button', { name: 'Post' }).click()
  await expect(timeline(page).getByText(text)).toBeVisible()
  return media
}

async function expectLoaded(img: ReturnType<Page['locator']>) {
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0)
}

test.describe('image uploads (real backend)', () => {
  test('PNG tweet: preview, post, real /media image, survives reload', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'png'))
    const text = 'Tweet with a PNG'
    const res = await postWithImage(page, text, { name: 'pic.png', mimeType: 'image/png', buffer: PNG })
    const media = await res
    expect(media.status()).toBe(200)
    expect(media.headers()['content-type']).toMatch(/^image\/png/)
    expect(media.headers()['x-content-type-options']).toBe('nosniff')

    const item = timeline(page).getByRole('listitem').filter({ hasText: text })
    const img = item.getByRole('img', { name: /Image attached to/ })
    await expect(img).toHaveAttribute('src', /^\/media\/[a-f0-9]{32}\.png$/)
    await expectLoaded(img)
    await expect(page.getByAltText('Selected image preview')).toHaveCount(0) // composer reset
    await expect(page.getByRole('alert')).toHaveCount(0)

    await page.reload()
    const again = timeline(page).getByRole('listitem').filter({ hasText: text }).getByRole('img', { name: /Image attached to/ })
    await expect(again).toBeVisible()
    await expectLoaded(again)
  })

  for (const [label, file, type, ext] of [
    ['JPEG', { name: 'pic.jpg', mimeType: 'image/jpeg', buffer: JPEG }, /^image\/jpeg/, 'jpg'],
    ['WebP', { name: 'pic.webp', mimeType: 'image/webp', buffer: WEBP }, /^image\/webp/, 'webp'],
  ] as const) {
    test(`${label} tweet is stored and served with its content type`, async ({ page }, info) => {
      await signIn(page, uniqueUser(info, label.toLowerCase()))
      const text = `Tweet with a ${label}`
      const media = await (await postWithImage(page, text, file))
      expect(media.status()).toBe(200)
      expect(media.headers()['content-type']).toMatch(type)
      const img = timeline(page).getByRole('listitem').filter({ hasText: text }).getByRole('img', { name: /Image attached to/ })
      await expect(img).toHaveAttribute('src', new RegExp(`^/media/[a-f0-9]{32}\\.${ext}$`))
      await expectLoaded(img)
    })
  }

  test('client rejects an unsupported type and > 5 MiB without any API request', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'cli'))
    const sent: string[] = []
    page.on('request', (r) => {
      if (isUpload(r)) sent.push(`${r.method()} ${r.url()}`)
    })
    const alert = page.getByRole('alert')

    await fileInput(page).setInputFiles({ name: 'anim.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
    await expect(alert).toHaveText('Unsupported image type')
    await expect(page.getByAltText('Selected image preview')).toHaveCount(0)

    await fileInput(page).setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: TOO_BIG })
    await expect(alert).toHaveText('Image too large')
    await expect(page.getByAltText('Selected image preview')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Post' })).toBeDisabled()

    // exactly 5 MiB is allowed by the client (boundary): the preview appears
    await fileInput(page).setInputFiles({ name: 'edge.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 - PNG.length)]) })
    await expect(page.getByAltText('Selected image preview')).toBeVisible()
    expect(sent).toEqual([])
  })

  test('server rejects a text file posing as PNG; the draft survives for a retry', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'fake'))
    const text = 'Draft that must survive'
    await fileInput(page).setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: NOT_AN_IMAGE })
    await page.getByRole('textbox', { name: 'Tweet text' }).fill(text)
    const post = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/tweets')
    await page.getByRole('button', { name: 'Post' }).click()
    expect((await post).status()).toBe(415)

    await expect(page.getByRole('alert')).toHaveText('Unsupported image type')
    await expect(page.getByRole('textbox', { name: 'Tweet text' })).toHaveValue(text)
    await expect(page.getByAltText('Selected image preview')).toBeVisible()
    await expect(timeline(page).getByRole('listitem')).toHaveCount(0)

    // retry: remove the bad image, post the text only
    await page.getByRole('button', { name: 'Remove image' }).click()
    await expect(page.getByRole('button', { name: 'Post' })).toBeEnabled()
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(timeline(page).getByText(text)).toBeVisible()
    await expect(timeline(page).getByRole('img', { name: /Image attached/ })).toHaveCount(0)
  })

  test('own avatar: change, shown everywhere, survives reload, remove restores initials', async ({ page }, info) => {
    const user = { ...uniqueUser(info, 'av'), name: 'Ada Lovelace' }
    await signIn(page, user)
    const text = 'Tweet by someone with a photo'
    await page.getByRole('textbox', { name: 'Tweet text' }).fill(text)
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(timeline(page).getByText(text)).toBeVisible()

    await page.getByRole('link', { name: 'Profile' }).click()
    const avatar = page.getByRole('img', { name: `Avatar of ${user.username}` })
    await expect(avatar).toHaveText('AL')
    const put = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/users/me/avatar')
    await fileInput(page).setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: AVATAR_PNG })
    expect((await put).status()).toBe(200)

    const profileImg = avatar.locator('img')
    await expect(profileImg).toHaveAttribute('src', /^\/media\/[a-f0-9]{32}\.png$/)
    await expectLoaded(profileImg)
    await expect(avatar).not.toHaveText('AL')
    const menuImg = page.getByRole('button', { name: /^Account menu/ }).locator('img')
    await expect(menuImg).toHaveAttribute('src', /^\/media\//)

    // compose box + own tweet, both via client-side navigation (auth context updated) ...
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
    await expect(page.locator('form').locator('img[src^="/media/"]')).toBeVisible()
    // ... and after a full reload (timeline re-fetched: the tweet carries the author's avatarUrl)
    await page.reload()
    const mine = timeline(page).getByRole('listitem').filter({ hasText: text }).locator('img[src^="/media/"]')
    await expect(mine).toBeVisible()
    await expectLoaded(mine)
    await expect(page.locator('form').locator('img[src^="/media/"]')).toBeVisible()
    await page.getByRole('link', { name: 'Profile' }).click()
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` }).locator('img')).toBeVisible()

    // Remove photo restores the initials everywhere
    // Cancel keeps the photo (S27)
    await page.getByRole('button', { name: 'Remove photo' }).click()
    await expect(page.getByRole('alertdialog', { name: 'Remove photo?' })).toContainText('Your profile will go back to showing your initials.')
    await page.getByRole('alertdialog', { name: 'Remove photo?' }).getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` }).locator('img')).toBeVisible()
    await page.getByRole('button', { name: 'Remove photo' }).click()
    await confirm(page, 'Remove photo?', 'Remove')
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` })).toHaveText('AL')
    await expect(page.getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Account menu/ }).locator('img')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` })).toHaveText('AL')
  })

  test('avatar upload rejects a fake image on the server and leaves the avatar unchanged', async ({ page }, info) => {
    const user = { ...uniqueUser(info, 'avbad'), name: 'Bad Avatar' }
    await signIn(page, user)
    await page.goto(`/u/${user.username}`)
    await fileInput(page).setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: NOT_AN_IMAGE })
    await expect(page.getByRole('alert')).toHaveText('Unsupported image type')
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` })).toHaveText('BA')
    await expect(page.getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
  })

  test("another user's profile has no photo controls (even when they have a photo)", async ({ page, playwright, baseURL }, info) => {
    const other = { ...uniqueUser(info, 'oth'), name: 'Other Person' }
    const otherApi = await apiSession(playwright, baseURL!, other)
    const up = await otherApi.put('/api/users/me/avatar', { multipart: { avatar: { name: 'o.png', mimeType: 'image/png', buffer: AVATAR_PNG } } })
    expect(up.status(), await up.text()).toBe(200)
    await signIn(page, uniqueUser(info, 'peek'))
    await page.goto(`/u/${other.username}`)
    const img = page.getByRole('img', { name: `Avatar of ${other.username}` }).locator('img')
    await expect(img).toBeVisible()
    await expectLoaded(img)
    await expect(page.getByRole('button', { name: 'Change photo' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Remove photo' })).toHaveCount(0)
    await expect(page.locator('input[type="file"]')).toHaveCount(0)
    await otherApi.dispose()
  })

  test('deleting an image tweet removes it and its file (media URL 404)', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'del'))
    const text = 'Tweet to delete with image'
    await postWithImage(page, text, { name: 'pic.png', mimeType: 'image/png', buffer: PNG })
    const item = timeline(page).getByRole('listitem').filter({ hasText: text })
    const src = await item.getByRole('img', { name: /Image attached/ }).getAttribute('src')
    expect(src).toMatch(/^\/media\/[a-f0-9]{32}\.png$/)
    expect((await page.request.get(src!)).status()).toBe(200)

    await item.getByRole('button', { name: 'Delete tweet' }).click()
    await confirmDelete(page)
    await expect(page.getByText(text)).toHaveCount(0)
    await expect.poll(async () => (await page.request.get(src!)).status()).toBe(404)
    await page.reload()
    await expect(page.getByText(text)).toHaveCount(0)
  })

  test('a follower sees the image tweet and the avatar of the author', async ({ page, browser, baseURL }, info) => {
    const author = { ...uniqueUser(info, 'auth'), name: 'Image Author' }
    const fan = uniqueUser(info, 'fan')
    await signIn(page, author)
    await page.goto(`/u/${author.username}`)
    const put = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/users/me/avatar')
    await fileInput(page).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: AVATAR_PNG })
    expect((await put).status()).toBe(200)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
    const text = 'Look at my picture'
    await postWithImage(page, text, { name: 'pic.png', mimeType: 'image/png', buffer: PNG })

    const ctx = await browser.newContext({ baseURL })
    try {
      const other = await ctx.newPage()
      await signIn(other, fan)
      await followViaApi(other.request, author.username)
      await other.goto('/')
      const item = timeline(other).getByRole('listitem').filter({ hasText: text })
      const attached = item.getByRole('img', { name: /Image attached to/ })
      await expect(attached).toBeVisible()
      await expectLoaded(attached)
      const face = item.locator('img[src^="/media/"]').first() // avatar is rendered first in the row
      await expect(face).not.toHaveAttribute('alt', /Image attached/)
      await expectLoaded(face)
      await expect(item.locator('img[src^="/media/"]')).toHaveCount(2)
    } finally {
      await ctx.close()
    }
  })

  test('signed-out avatar upload and delete are 401', async ({ playwright, baseURL }) => {
    const anon = await playwright.request.newContext({ baseURL })
    try {
      const put = await anon.put('/api/users/me/avatar', { multipart: { avatar: { name: 'a.png', mimeType: 'image/png', buffer: PNG } } })
      expect(put.status()).toBe(401)
      expect((await anon.delete('/api/users/me/avatar')).status()).toBe(401)
    } finally {
      await anon.dispose()
    }
  })
})
