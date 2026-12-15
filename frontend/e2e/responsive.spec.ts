import { expect, test, type Page } from '@playwright/test'
import { signIn, uniqueUser } from './helpers'

// S5 + S22: mobile < 640 (bottom icon bar), 640-1279 icon rail (88px), >= 1280 labelled rail (275px); right column (350px) from 1000px.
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
          await expect(page.getByRole('list', { name: 'Timeline' }).getByRole('listitem')).toHaveCount(1)
        }

        await expectNoHorizontalOverflow(page)

        const nav = page.getByRole('navigation', { name: 'Main' })
        const box = (await nav.boundingBox())!
        await expect(nav.getByRole('link', { name: 'Home' })).toBeVisible()
        if (width < 640) {
          // bottom tab bar: glued to the bottom edge, full width; no rail
          expect(box.y + box.height).toBeCloseTo(HEIGHT, 0)
          expect(box.width).toBeCloseTo(width, 0)
          await expect(page.getByRole('link', { name: 'Twitter Clone' })).toBeHidden()
          await expect(nav.getByRole('button', { name: 'Log out' })).toBeVisible()
          await expect(page.getByRole('button', { name: /^Account menu/ })).toBeHidden()
        } else {
          // left rail: sticky, full height, to the left of the centre column; icon-only below 1280, with labels from 1280
          const rail = page.getByRole('banner')
          const railBox = (await rail.boundingBox())!
          expect(railBox.y).toBeCloseTo(0, 0)
          expect(railBox.height).toBeCloseTo(HEIGHT, 0)
          expect(railBox.x + railBox.width).toBeLessThanOrEqual((await page.getByRole('main').boundingBox())!.x + 1)
          await expect(page.getByRole('link', { name: 'Twitter Clone' })).toBeVisible()
          await expect(page.getByRole('link', { name: 'Post' })).toBeVisible()
          const homeWidth = (await nav.getByRole('link', { name: 'Home' }).boundingBox())!.width
          if (width >= 1280) expect(homeWidth).toBeGreaterThan(100)
          else expect(homeWidth).toBeLessThan(80)
          await page.getByRole('button', { name: /^Account menu/ }).click()
          await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
          await expect(page.getByRole('menuitem', { name: /^Theme:/ })).toBeVisible()
          await page.keyboard.press('Escape')
        }

        // Centre column: max 600px, shrinks when rail (88 / 275px from 1280) and right column (350px from 1000) need the room
        const w = await mainWidth(page)
        if (width < 640) expect(w).toBe(Math.min(600, width))
        else expect(w).toBe(Math.min(600, width - (width >= 1280 ? 275 : 88) - (width >= 1000 ? 350 : 0)))

        if (SHOTS.includes(width)) await page.screenshot({ path: `test-results/shots/${route}-${width}.png`, fullPage: true })
      })
    }
  })
}

test('left rail grows labels at the xl (1280) breakpoint', async ({ page }, info) => {
  await signIn(page, uniqueUser(info, 'lg'))
  await page.setViewportSize({ width: 1279, height: HEIGHT })
  const railWidth = async () => (await page.getByRole('banner').boundingBox())!.width
  expect(await railWidth()).toBe(88)
  await page.setViewportSize({ width: 1280, height: HEIGHT })
  await expect.poll(railWidth).toBe(275)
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
