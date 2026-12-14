import { expect, test, type Page } from '@playwright/test'
import { signIn, uniqueUser } from './helpers'

// S5: mobile < 640, tablet 640-1024, desktop > 1024. Tailwind sm = 640, lg = 1024.
const WIDTHS = [360, 639, 640, 768, 1023, 1024, 1280]
const HEIGHT = 800
const SHOTS = [360, 768, 1280]

async function expectNoHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll, `scrollWidth ${scroll} > clientWidth ${client}`).toBeLessThanOrEqual(client)
}

async function mainWidth(page: Page) {
  return (await page.getByRole('main').boundingBox())!.width
}

for (const route of ['home', 'profile'] as const) {
  test.describe(`responsive: ${route}`, () => {
    for (const width of WIDTHS) {
      test(`${width}px`, async ({ page }, info) => {
        const user = { ...uniqueUser(info, 'rsp'), name: 'Responsive Longname Person With Many Words' }
        await page.setViewportSize({ width, height: HEIGHT })
        await signIn(page, user)
        if (route === 'profile') {
          await page.getByRole('link', { name: 'Profile' }).click()
          await expect(page.getByRole('heading', { name: user.name })).toBeVisible()
        } else {
          // long unbroken text must wrap instead of overflowing
          await page.getByRole('textbox', { name: 'Tweet text' }).fill('x'.repeat(200))
          await page.getByRole('button', { name: 'Post' }).click()
          await expect(page.getByRole('list', { name: 'Your tweets this session' }).getByRole('listitem')).toHaveCount(1)
        }

        await expectNoHorizontalOverflow(page)

        const nav = page.getByRole('navigation', { name: 'Main' })
        const box = (await nav.boundingBox())!
        if (width < 640) {
          // bottom bar: glued to the bottom edge, full width; the brand link is hidden
          expect(box.y + box.height).toBeCloseTo(HEIGHT, 0)
          expect(box.width).toBeCloseTo(width, 0)
          await expect(nav.getByRole('link', { name: 'Twitter Clone' })).toBeHidden()
        } else {
          // top bar: at the top edge, brand visible
          expect(box.y).toBeCloseTo(0, 0)
          await expect(nav.getByRole('link', { name: 'Twitter Clone' })).toBeVisible()
        }
        await expect(nav.getByRole('link', { name: 'Home' })).toBeVisible()
        await expect(nav.getByRole('button', { name: 'Log out' })).toBeVisible()

        // Column: max-w-xl (576) up to 1023, max-w-2xl (672) from 1024
        const w = await mainWidth(page)
        if (width >= 1024) expect(w).toBe(672)
        else expect(w).toBe(Math.min(width, 576)) // narrower viewports: full width

        if (SHOTS.includes(width)) await page.screenshot({ path: `test-results/shots/${route}-${width}.png`, fullPage: true })
      })
    }
  })
}

test('main column grows at the lg (1024) breakpoint', async ({ page }, info) => {
  await signIn(page, uniqueUser(info, 'lg'))
  await page.setViewportSize({ width: 1023, height: HEIGHT })
  const narrow = await mainWidth(page)
  await page.setViewportSize({ width: 1024, height: HEIGHT })
  await expect.poll(() => mainWidth(page)).toBeGreaterThan(narrow)
})

test('auth pages do not overflow on small screens', async ({ page }) => {
  for (const width of [360, 639]) {
    await page.setViewportSize({ width, height: HEIGHT })
    for (const path of ['/login', '/register']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'Twitter Clone' })).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }
  }
})
