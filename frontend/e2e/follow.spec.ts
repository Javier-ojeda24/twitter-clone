import { expect, test } from '@playwright/test'
import { followEndpointsExist, registerViaApi, signIn, uniqueUser } from './helpers'

test('follow and unfollow another user', async ({ page }, info) => {
  // The follow endpoints live in feature/follows: this test activates by itself once they are merged.
  test.skip(
    !(await followEndpointsExist(page.request)),
    'Backend has no follow endpoints yet (POST /users/:username/follow answers 404): they are in feature/follows.',
  )

  const a = uniqueUser(info, 'fa')
  const b = { ...uniqueUser(info, 'fb'), name: 'Bee Target' }
  await registerViaApi(page.request, b)
  await signIn(page, a)

  await page.goto(`/u/${b.username}`)
  const followers = page.getByText('followers', { exact: true }).locator('..').getByRole('definition')
  const follow = page.getByRole('button', { name: 'Follow', exact: true })
  const unfollow = page.getByRole('button', { name: 'Unfollow' })

  await expect(follow).toBeVisible()
  await expect(followers).toHaveText('0')

  await follow.click()
  await expect(unfollow).toBeVisible()
  await expect(followers).toHaveText('1')

  // Persists after reload (button state is derived from the server)
  await page.reload()
  await expect(unfollow).toBeVisible()
  await expect(followers).toHaveText('1')

  // My own profile now counts one "following"
  await page.getByRole('link', { name: 'Profile' }).click()
  await expect(page.getByText('following', { exact: true }).locator('..').getByRole('definition')).toHaveText('1')

  await page.goto(`/u/${b.username}`)
  await unfollow.click()
  await expect(follow).toBeVisible()
  await expect(followers).toHaveText('0')
  await page.reload()
  await expect(follow).toBeVisible()
  await expect(followers).toHaveText('0')
})
