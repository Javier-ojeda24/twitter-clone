import { expect, test, type Page } from '@playwright/test'
import { confirm, confirmation, confirmDelete, logOut, openLogOut, registerViaApi, signIn, tweetViaApi, uniqueUser } from './helpers'

// S27: confirmation dialogs (delete tweet, log out) and the post-login landing, against the real backend.

const logIn = async (page: Page, user: { username: string; password: string }) => {
  await page.getByLabel('Email or username', { exact: true }).fill(user.username)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Log in' }).click()
}
const feed = (page: Page) => expect(page.getByRole('heading', { name: 'Home' })).toBeAttached()

/** Requests of one kind seen by the page (cancel must send none). */
function watch(page: Page, method: string, pattern: RegExp) {
  const seen: string[] = []
  page.on('request', (r) => {
    if (r.method() === method && pattern.test(new URL(r.url()).pathname)) seen.push(r.url())
  })
  return seen
}

test.describe('delete tweet confirmation', () => {
  test('Cancel and Escape keep the tweet and send no request; Confirm deletes it for good', async ({ page }, info) => {
    const user = uniqueUser(info, 'cdel')
    await signIn(page, user)
    await tweetViaApi(page.request, 'confirm me')
    await page.reload()
    const deletes = watch(page, 'DELETE', /\/tweets\/\d+$/)
    const item = page.getByRole('list', { name: 'Timeline' }).getByRole('listitem').filter({ hasText: 'confirm me' })
    const trigger = item.getByRole('button', { name: 'Delete tweet' })

    await trigger.click()
    const dialog = confirmation(page, 'Delete tweet?')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("This can't be undone and it will be removed from your profile and the timelines of your followers.")
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()

    await trigger.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    expect(deletes).toEqual([])
    await expect(item).toBeVisible()

    await trigger.click()
    await confirmDelete(page)
    await expect(page.getByText('confirm me')).toHaveCount(0)
    expect(deletes).toHaveLength(1)
    await page.reload()
    await expect(page.getByText('confirm me')).toHaveCount(0)
  })

  test('on a phone the dialog actions are full width and stacked, and Tab stays inside', async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 700 } })
    const page = await context.newPage()
    await signIn(page, uniqueUser(info, 'cmob'))
    await tweetViaApi(page.request, 'phone tweet')
    await page.reload()
    await page.getByRole('button', { name: 'Delete tweet' }).click()
    const dialog = confirmation(page, 'Delete tweet?')
    await expect(dialog).toBeVisible()
    const panel = (await dialog.boundingBox())!
    const cancel = (await dialog.getByRole('button', { name: 'Cancel' }).boundingBox())!
    const del = (await dialog.getByRole('button', { name: 'Delete' }).boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(375)
    for (const b of [cancel, del]) expect(b.width).toBeGreaterThan(panel.width * 0.85)
    expect(del.y).toBeLessThan(cancel.y) // stacked: the primary action on top, Cancel below
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden')

    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Shift+Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await context.close()
  })
})

test.describe('log out confirmation', () => {
  test('Escape keeps the session (reload proves it); Confirm ends it server-side', async ({ page }, info) => {
    const user = uniqueUser(info, 'clo')
    await signIn(page, user)
    const logouts = watch(page, 'POST', /\/auth\/logout$/)

    await openLogOut(page)
    await expect(confirmation(page, 'Log out?')).toContainText('You can log back in at any time.')
    await expect(confirmation(page, 'Log out?').getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(confirmation(page, 'Log out?')).toHaveCount(0)
    expect(logouts).toEqual([])
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()

    await openLogOut(page)
    await confirmation(page, 'Log out?').getByRole('button', { name: 'Cancel' }).click()
    expect(logouts).toEqual([])
    await expect(page).toHaveURL(/\/$/)

    await openLogOut(page)
    await confirm(page, 'Log out?', 'Log out')
    await expect(page).toHaveURL(/\/login$/)
    expect(logouts).toHaveLength(1)
    expect((await page.request.get('/api/auth/me')).status()).toBe(401)
  })
})

test.describe('post-login landing', () => {
  test('from /login lands on the feed and the history entry is replaced (Back does not return to the form)', async ({ page }, info) => {
    const user = uniqueUser(info, 'land')
    await registerViaApi(page.request, user)
    await page.goto('/login')
    await logIn(page, user)
    await expect(page).toHaveURL(/\/$/)
    await feed(page)
    await page.goBack()
    await expect(page).not.toHaveURL(/\/login/)
    await expect(page.getByRole('heading', { name: 'Log in' })).toHaveCount(0)
  })

  test('a protected deep link goes to /login first, then lands on the feed (not on that page)', async ({ page }, info) => {
    const user = uniqueUser(info, 'deep')
    await registerViaApi(page.request, user)
    await page.goto(`/u/${user.username}`)
    await expect(page).toHaveURL(/\/login$/)
    await logIn(page, user)
    await expect(page).toHaveURL(/\/$/)
    await feed(page)
  })

  test('logging out on the profile and logging in again lands on the feed, not on the profile', async ({ page }, info) => {
    const user = uniqueUser(info, 'prof')
    await signIn(page, user)
    await page.getByRole('link', { name: 'Profile' }).click()
    await expect(page).toHaveURL(new RegExp(`/u/${user.username}$`))
    await logOut(page)
    await expect(page).toHaveURL(/\/login$/)
    await logIn(page, user)
    await expect(page).toHaveURL(/\/$/)
    await feed(page)
  })
})
