import { expect, test, type Page } from '@playwright/test'
import { signIn, uniqueUser } from './helpers'

const LIGHT_BG = 'rgb(255, 255, 255)'
const DARK_BG = 'rgb(0, 0, 0)'

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme)
const bodyBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const colorScheme = (page: Page) => page.evaluate(() => document.documentElement.style.colorScheme)

/** Blocks the React bundle entry: whatever is applied then comes from the inline script in index.html alone. */
async function withoutApp(page: Page) {
  await page.route('**/src/main.tsx*', (route) => route.abort())
}

for (const scheme of ['dark', 'light'] as const) {
  test.describe(`system preference: ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test('is applied before first paint, without any app code', async ({ page }) => {
      await withoutApp(page)
      await page.goto('/login', { waitUntil: 'domcontentloaded' })
      expect(await theme(page)).toBe(scheme)
      expect(await colorScheme(page)).toBe(scheme)
    })

    test('is applied by the app and follows live system changes while on System', async ({ page }) => {
      await page.goto('/login')
      await expect(page.getByRole('heading', { name: 'Twitter Clone' })).toBeVisible()
      expect(await theme(page)).toBe(scheme)
      expect(await bodyBackground(page)).toBe(scheme === 'dark' ? DARK_BG : LIGHT_BG)
      const other = scheme === 'dark' ? 'light' : 'dark'
      await page.emulateMedia({ colorScheme: other })
      await expect.poll(() => theme(page)).toBe(other)
      expect(await bodyBackground(page)).toBe(other === 'dark' ? DARK_BG : LIGHT_BG)
    })
  })
}

test.describe('explicit choice', () => {
  test.use({ colorScheme: 'dark' })

  test('toggle cycles, persists across reload with no flash, and System returns to the OS theme', async ({ page }) => {
    await page.goto('/login')
    const toggle = page.getByRole('button', { name: /^Theme:/ })
    await expect(toggle).toHaveAccessibleName('Theme: System. Switch to Light.')
    expect(await theme(page)).toBe('dark')

    await toggle.click() // Light
    await expect(toggle).toHaveAccessibleName('Theme: Light. Switch to Dark.')
    expect(await theme(page)).toBe('light')
    expect(await bodyBackground(page)).toBe(LIGHT_BG)
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light')

    // reload: the explicit choice wins over the dark OS preference, already at domcontentloaded and without app code
    await withoutApp(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    expect(await theme(page)).toBe('light')
    expect(await colorScheme(page)).toBe('light')
    await page.unroute('**/src/main.tsx*')

    await page.reload()
    await expect(page.getByRole('button', { name: 'Theme: Light. Switch to Dark.' })).toBeVisible()

    await page.getByRole('button', { name: /^Theme:/ }).click() // Dark
    expect(await theme(page)).toBe('dark')
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')
    await page.getByRole('button', { name: /^Theme:/ }).click() // System
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull()
    await expect(page.getByRole('button', { name: 'Theme: System. Switch to Light.' })).toBeVisible()
  })

  test('toggle is keyboard operable and an explicit choice ignores OS changes', async ({ page }) => {
    await page.goto('/login')
    const toggle = page.getByRole('button', { name: /^Theme:/ })
    await toggle.focus()
    await page.keyboard.press('Enter')
    expect(await theme(page)).toBe('light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await theme(page)).toBe('light')
  })

  test('a blocked localStorage does not break the page', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError')
        },
      })
    })
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Twitter Clone' })).toBeVisible()
    expect(await theme(page)).toBe('dark')
    await page.getByRole('button', { name: /^Theme:/ }).click()
    expect(await theme(page)).toBe('light')
  })

  test('the toggle is also reachable inside the app shell (account menu)', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'thm'))
    await page.getByRole('button', { name: /^Account menu/ }).click()
    await page.getByRole('menuitem', { name: /^Theme:/ }).click()
    expect(await theme(page)).toBe('light')
  })
})
