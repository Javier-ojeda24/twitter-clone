import { expect, test, type Page } from '@playwright/test'
import { apiSession, followViaApi, registerViaApi, signIn, tweetViaApi, uniqueUser } from './helpers'

// Both themes x 360/768/1024/1280: no horizontal overflow on any screen. Screenshots go to the git-ignored test-results/ for review.
const WIDTHS = [360, 768, 1024, 1280]
const THEMES = ['light', 'dark'] as const

async function expectNoHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll, `scrollWidth ${scroll} > clientWidth ${client}`).toBeLessThanOrEqual(client)
}

for (const scheme of THEMES) {
  for (const width of WIDTHS) {
    test.describe(`${scheme} ${width}px`, () => {
      test.use({ colorScheme: scheme, viewport: { width, height: 800 } })

      test('auth pages', async ({ page }) => {
        for (const path of ['login', 'register']) {
          await page.goto(`/${path}`)
          await expect(page.getByRole('heading', { name: 'Twitter Clone' })).toBeVisible()
          expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(scheme)
          await expectNoHorizontalOverflow(page)
          await page.screenshot({ path: `test-results/shots/${path}-${scheme}-${width}.png`, fullPage: true })
        }
      })

      test('timeline with likes, load more and search', async ({ page, playwright, baseURL }, info) => {
        const me = { ...uniqueUser(info, 'tlv'), name: 'Ada Lovelace' }
        const poster = { ...uniqueUser(info, 'pov'), name: 'Grace Hopper Longname Person' }
        const posterApi = await apiSession(playwright, baseURL!, poster)
        await posterApi.patch('/api/users/me', { data: { bio: 'Compilers, COBOL and a very long bio that must wrap inside the card instead of overflowing.' } })
        for (let i = 1; i <= 22; i++) await tweetViaApi(posterApi, i === 22 ? 'y'.repeat(150) : `Timeline tweet ${i}: a little longer so that it wraps on small screens.`)
        await signIn(page, me)
        await followViaApi(page.request, poster.username)
        await page.reload()
        const items = page.getByRole('list', { name: 'Timeline' }).getByRole('listitem')
        await expect(items).toHaveCount(20)
        await items.first().getByRole('button', { name: 'Like' }).click()
        await expect(items.first().getByRole('button', { name: 'Unlike' })).toHaveText('1')
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/timeline-${scheme}-${width}.png`, fullPage: true })

        await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Search' }).click()
        await page.getByRole('searchbox', { name: 'Search users' }).fill(poster.username)
        await expect(page.getByRole('list', { name: 'Search results' }).getByRole('listitem')).toHaveCount(1)
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/search-${scheme}-${width}.png`, fullPage: true })
        await page.getByRole('searchbox', { name: 'Search users' }).fill('zz_nobody_matches_this')
        await expect(page.getByText('No users found.')).toBeVisible()
        await expectNoHorizontalOverflow(page)
        await posterApi.dispose()
      })

      test('home and profiles', async ({ page, request }, info) => {
        const me = { ...uniqueUser(info, 'vis'), name: 'Ada Lovelace' }
        const other = { ...uniqueUser(info, 'oth'), name: 'Grace Hopper Longname Person' }
        await registerViaApi(request, other)
        await signIn(page, me)
        await page.getByRole('textbox', { name: 'Tweet text' }).fill('Hello world, this is my first tweet. It is a little longer so that it wraps on small screens.')
        await page.getByRole('button', { name: 'Post' }).click()
        const list = page.getByRole('list', { name: 'Timeline' })
        await expect(list.getByRole('listitem')).toHaveCount(1) // the compose box is cleared only after the first post resolved
        await page.getByRole('textbox', { name: 'Tweet text' }).fill('x'.repeat(120))
        await page.getByRole('button', { name: 'Post' }).click()
        await expect(list.getByRole('listitem')).toHaveCount(2)
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/home-${scheme}-${width}.png`, fullPage: true })

        await page.getByRole('link', { name: 'Profile' }).click()
        await expect(page.getByRole('heading', { name: me.name })).toBeVisible()
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/profile-own-${scheme}-${width}.png`, fullPage: true })

        await page.goto(`/u/${other.username}`)
        await expect(page.getByRole('heading', { name: other.name })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Follow', exact: true })).toBeEnabled() // follow status resolved
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/profile-other-${scheme}-${width}.png`, fullPage: true })

        await page.goto('/u/nobody_here_404')
        await expect(page.getByRole('heading', { name: 'User not found' })).toBeVisible()
        await expectNoHorizontalOverflow(page)
        await page.screenshot({ path: `test-results/shots/notfound-${scheme}-${width}.png`, fullPage: true })
      })
    })
  }
}
