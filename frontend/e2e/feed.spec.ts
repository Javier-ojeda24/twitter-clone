import { expect, test } from '@playwright/test'
import { apiSession, confirmDelete, followViaApi, signIn, tweetViaApi, uniqueUser } from './helpers'

const timeline = (page: import('@playwright/test').Page) => page.getByRole('list', { name: 'Timeline' })

test.describe('timeline, likes and search', () => {
  test('a followed user\'s tweet appears in my timeline, a stranger\'s does not', async ({ page, playwright, baseURL }, info) => {
    const me = uniqueUser(info, 'tl')
    const friend = { ...uniqueUser(info, 'frd'), name: 'Friendly Poster' }
    const stranger = uniqueUser(info, 'str')
    const friendApi = await apiSession(playwright, baseURL!, friend)
    const strangerApi = await apiSession(playwright, baseURL!, stranger)
    await tweetViaApi(friendApi, 'hello from my friend')
    await tweetViaApi(strangerApi, 'hello from a stranger')

    await signIn(page, me)
    await expect(page.getByText('Follow people to see their tweets here.')).toBeVisible()

    // follow through the UI, then Home shows the friend's tweet
    await page.goto(`/u/${friend.username}`)
    await page.getByRole('button', { name: 'Follow', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Unfollow' })).toBeVisible()
    await page.getByRole('link', { name: 'Home' }).click()

    const item = timeline(page).getByRole('listitem').filter({ hasText: 'hello from my friend' })
    await expect(item).toBeVisible()
    await expect(item.getByRole('link', { name: 'Friendly Poster' })).toHaveAttribute('href', `/u/${friend.username}`)
    await expect(page.getByText('hello from a stranger')).toHaveCount(0)

    // my own tweet is prepended on top and can be deleted from the timeline
    await page.getByRole('textbox', { name: 'Tweet text' }).fill('my own post')
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(timeline(page).getByRole('listitem').first()).toContainText('my own post')
    await timeline(page).getByRole('listitem').first().getByRole('button', { name: 'Delete tweet' }).click()
    await confirmDelete(page)
    await expect(page.getByText('my own post')).toHaveCount(0)
    await friendApi.dispose()
    await strangerApi.dispose()
  })

  test('like and unlike update the counter and persist', async ({ page, playwright, baseURL }, info) => {
    const me = uniqueUser(info, 'lk')
    const author = uniqueUser(info, 'aut')
    const authorApi = await apiSession(playwright, baseURL!, author)
    await tweetViaApi(authorApi, 'like me please')
    await signIn(page, me)
    await page.goto(`/u/${author.username}`)
    await page.getByRole('button', { name: 'Follow', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Unfollow' })).toBeVisible()
    await page.getByRole('link', { name: 'Home' }).click()

    const item = timeline(page).getByRole('listitem').filter({ hasText: 'like me please' })
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('0')
    await item.getByRole('button', { name: 'Like' }).click()
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveText('1')
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveAttribute('aria-pressed', 'true')

    await page.reload()
    await expect(item.getByRole('button', { name: 'Unlike' })).toHaveText('1') // persisted by the server

    await item.getByRole('button', { name: 'Unlike' }).click()
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('0')
    await page.reload()
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('0')
    await authorApi.dispose()
  })

  test('search finds a user and opens the profile', async ({ page, playwright, baseURL }, info) => {
    const me = uniqueUser(info, 'sr')
    const target = { ...uniqueUser(info, 'tgt'), name: 'Searchable Person' }
    const targetApi = await apiSession(playwright, baseURL!, target)
    const patch = await targetApi.patch('/api/users/me', { data: { bio: 'I am findable' } })
    expect(patch.status()).toBe(200)
    await signIn(page, me)

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/search$/)
    const box = page.getByRole('searchbox', { name: 'Search users' })
    await box.fill('   ')
    await expect(page.getByText('No users found.')).toHaveCount(0)
    await box.fill(target.username)
    const result = page.getByRole('list', { name: 'Search results' }).getByRole('listitem')
    await expect(result).toHaveCount(1)
    await expect(result).toContainText('Searchable Person')
    await expect(result).toContainText('I am findable')
    await result.getByRole('link', { name: /Searchable Person/ }).click()
    await expect(page).toHaveURL(new RegExp(`/u/${target.username}$`))
    await expect(page.getByRole('heading', { name: 'Searchable Person' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Search' }).click()
    await page.getByRole('searchbox', { name: 'Search users' }).fill('zz_nobody_matches_this')
    await expect(page.getByText('No users found.')).toBeVisible()
    await targetApi.dispose()
  })

  test('Load more appends the next page of a timeline with more than 20 tweets', async ({ page, playwright, baseURL }, info) => {
    const me = uniqueUser(info, 'lm')
    const poster = uniqueUser(info, 'pst')
    const posterApi = await apiSession(playwright, baseURL!, poster)
    for (let i = 1; i <= 25; i++) await tweetViaApi(posterApi, `bulk tweet ${i}`)
    await signIn(page, me)
    await followViaApi(page.request, poster.username)
    await page.reload()

    const items = timeline(page).getByRole('listitem')
    await expect(items).toHaveCount(20)
    await expect(items.first()).toContainText('bulk tweet 25') // newest first
    await page.getByRole('button', { name: 'Load more' }).click()
    await expect(items).toHaveCount(25)
    await expect(items.last()).toContainText('bulk tweet 1')
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
    await posterApi.dispose()
  })
})
