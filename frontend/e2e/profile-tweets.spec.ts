import { expect, test, type Page } from '@playwright/test'
import { apiSession, confirmDelete, signIn, tweetViaApi, uniqueUser } from './helpers'

// S26: the profile lists the user's tweets (GET /users/:username/tweets), against the real backend.

const tweetList = (page: Page, username: string) => page.getByRole('list', { name: `Tweets by ${username}` })
const MONTH = '(January|February|March|April|May|June|July|August|September|October|November|December)'

test.describe('profile tweet list', () => {
  test('own profile lists my tweets newest first and Joined is en-US under an es-AR browser', async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({ baseURL, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' })
    const page = await context.newPage()
    const user = uniqueUser(info, 'own')
    await signIn(page, user)
    await tweetViaApi(page.request, 'profile first')
    await tweetViaApi(page.request, 'profile second')
    await tweetViaApi(page.request, 'profile third')

    await page.getByRole('link', { name: 'Profile' }).click()
    await expect(page).toHaveURL(new RegExp(`/u/${user.username}$`))
    const items = tweetList(page, user.username).getByRole('listitem')
    await expect(items).toHaveCount(3)
    await expect(items).toHaveText([/profile third/, /profile second/, /profile first/])

    // the browser reports es-AR, the UI still formats dates with en-US
    expect(await page.evaluate(() => navigator.language)).toBe('es-AR')
    await expect(page.getByText(new RegExp(`^Joined ${MONTH} [0-9]{4}$`))).toBeVisible()
    await context.close()
  })

  test("another user sees the same tweets, can like and unlike, and has no delete control", async ({ page, playwright, baseURL }, info) => {
    const author = uniqueUser(info, 'aut')
    const viewer = uniqueUser(info, 'vw')
    const authorApi = await apiSession(playwright, baseURL!, author)
    await tweetViaApi(authorApi, 'older one')
    await tweetViaApi(authorApi, 'newer one')
    await signIn(page, viewer)

    await page.goto(`/u/${author.username}`)
    const items = tweetList(page, author.username).getByRole('listitem')
    await expect(items).toHaveText([/newer one/, /older one/])
    await expect(page.getByRole('button', { name: 'Delete tweet' })).toHaveCount(0)

    const item = items.filter({ hasText: 'newer one' })
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('0')
    await item.getByRole('button', { name: 'Like' }).click()
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveText('1')
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveText('1') // persisted
    await item.getByRole('button', { name: 'Unlike' }).click()
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('0')
    await authorApi.dispose()
  })

  test('Load more appends the next page without duplicates and disappears at the end', async ({ page, playwright, baseURL }, info) => {
    const author = uniqueUser(info, 'pg')
    const authorApi = await apiSession(playwright, baseURL!, author)
    for (let i = 1; i <= 25; i++) await tweetViaApi(authorApi, `page tweet ${i}`)
    await signIn(page, uniqueUser(info, 'pgv'))

    await page.goto(`/u/${author.username}`)
    const items = tweetList(page, author.username).getByRole('listitem')
    await expect(items).toHaveCount(20)
    await expect(items.first()).toContainText('page tweet 25')
    await expect(items.last()).toContainText('page tweet 6')
    await page.getByRole('button', { name: 'Load more' }).click()
    await expect(items).toHaveCount(25)
    await expect(items.last()).toContainText('page tweet 1')
    const texts = (await items.getByText(/^page tweet \d+$/).allTextContents()).map((t) => t.replace('page tweet ', ''))
    expect(new Set(texts).size).toBe(25)
    expect(texts).toEqual(Array.from({ length: 25 }, (_, i) => String(25 - i)))
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
    await authorApi.dispose()
  })

  test('a new user sees the empty state', async ({ page }, info) => {
    const user = uniqueUser(info, 'emp')
    await signIn(page, user)
    await page.goto(`/u/${user.username}`)
    await expect(page.getByText('No tweets yet')).toBeVisible()
    await expect(page.getByRole('list', { name: `Tweets by ${user.username}` })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
  })

  test('an unknown username shows the not-found state and no tweets error', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'nf'))
    const failed: string[] = []
    page.on('response', (res) => {
      if (/\/users\/[^/]+\/tweets/.test(res.url()) && res.status() >= 400) failed.push(`${res.status()} ${res.url()}`)
    })
    await page.goto('/u/nobody_here_404')
    await expect(page.getByRole('heading', { name: 'User not found' })).toBeVisible()
    await expect(page.getByText('There is no user @nobody_here_404.')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    await expect(page.getByText('No tweets yet')).toHaveCount(0)
    expect(failed).toEqual([])
  })

  test('deleting an own tweet from the profile removes it, also after a reload', async ({ page }, info) => {
    const user = uniqueUser(info, 'del')
    await signIn(page, user)
    await tweetViaApi(page.request, 'keep me')
    await tweetViaApi(page.request, 'delete me')
    await page.goto(`/u/${user.username}`)
    const items = tweetList(page, user.username).getByRole('listitem')
    await expect(items).toHaveCount(2)
    await items.filter({ hasText: 'delete me' }).getByRole('button', { name: 'Delete tweet' }).click()
    await confirmDelete(page)
    await expect(items).toHaveCount(1)
    await expect(page.getByText('delete me')).toHaveCount(0)
    await page.reload()
    await expect(items).toHaveCount(1)
    await expect(items.first()).toContainText('keep me')
  })
})
