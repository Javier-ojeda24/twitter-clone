import { expect, test, type Page } from '@playwright/test'
import { registerViaApi, signIn, uniqueUser } from './helpers'

const count = (page: Page, label: 'followers' | 'following') =>
  page.getByText(label, { exact: true }).locator('..').getByRole('definition')

test.describe('follow', () => {
  test('follow and unfollow another user: button, counts and persistence', async ({ page }, info) => {
    const a = uniqueUser(info, 'fa')
    const b = { ...uniqueUser(info, 'fb'), name: 'Bee Target' }
    await registerViaApi(page.request, b)
    await signIn(page, a)

    await page.goto(`/u/${b.username}`)
    const follow = page.getByRole('button', { name: 'Follow', exact: true })
    const unfollow = page.getByRole('button', { name: 'Unfollow' })

    await expect(follow).toBeVisible()
    await expect(count(page, 'followers')).toHaveText('0')
    await expect(count(page, 'following')).toHaveText('0')

    await follow.click()
    await expect(unfollow).toBeVisible()
    await expect(count(page, 'followers')).toHaveText('1') // +1 on the followed profile

    // Persists after reload (button state is derived from the server)
    await page.reload()
    await expect(unfollow).toBeVisible()
    await expect(count(page, 'followers')).toHaveText('1')

    // My own profile now counts one "following", and I am not offered to follow myself
    await page.getByRole('link', { name: 'Profile' }).click()
    await expect(count(page, 'following')).toHaveText('1')
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(Follow|Unfollow)$/ })).toHaveCount(0)

    await page.goto(`/u/${b.username}`)
    await unfollow.click()
    await expect(follow).toBeVisible()
    await expect(count(page, 'followers')).toHaveText('0') // -1
    await page.reload()
    await expect(follow).toBeVisible()
    await expect(count(page, 'followers')).toHaveText('0')
  })

  test('following yourself is not offered, whatever the case of the URL', async ({ page }, info) => {
    const me = uniqueUser(info, 'self')
    await signIn(page, me)
    await page.goto(`/u/${me.username.toUpperCase()}`)
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(Follow|Unfollow)$/ })).toHaveCount(0)
  })

  test('an unknown profile shows 404 and no follow button', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'nf'))
    await page.goto('/u/nobody_here_404')
    await expect(page.getByRole('heading', { name: 'User not found' })).toBeVisible()
    await expect(page.getByRole('button', { name: /follow/i })).toHaveCount(0)
  })
})
