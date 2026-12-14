import { expect, test } from '@playwright/test'
import { followEndpointsExist, registerViaApi, signIn, uniqueUser } from './helpers'

test.describe('profile', () => {
  test('edit own name and bio, avatar initials follow the name', async ({ page }, info) => {
    const user = { ...uniqueUser(info, 'prof'), name: 'Ada Lovelace' }
    await signIn(page, user)
    await page.getByRole('link', { name: 'Profile' }).click()
    await expect(page).toHaveURL(new RegExp(`/u/${user.username}$`))
    await expect(page.getByRole('heading', { name: 'Ada Lovelace' })).toBeVisible()
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` })).toHaveText('AL')
    await expect(page.getByRole('button', { name: /^(Follow|Unfollow)$/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'Edit profile' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Grace Hopper')
    await page.getByLabel('Bio').fill('Compilers are <b>great</b>')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible()
    await expect(page.getByText('Compilers are <b>great</b>')).toBeVisible()
    await expect(page.getByRole('img', { name: `Avatar of ${user.username}` })).toHaveText('GH')

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Grace Hopper' })).toBeVisible()
    await expect(page.getByText('Compilers are <b>great</b>')).toBeVisible()
  })

  test('over-long name and bio are rejected client-side', async ({ page }, info) => {
    const user = uniqueUser(info, 'lim')
    await signIn(page, user)
    await page.goto(`/u/${user.username}`)
    await page.getByRole('button', { name: 'Edit profile' }).click()
    await page.getByLabel('Name', { exact: true }).fill('n'.repeat(51))
    await page.getByLabel('Bio').fill('b'.repeat(161))
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Name must be at most 50 characters.')).toBeVisible()
    await expect(page.getByText('Bio must be at most 160 characters.')).toBeVisible()
  })

  test('unknown user shows the not-found page', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'nf'))
    await page.goto('/u/nobody_here_404')
    await expect(page.getByRole('heading', { name: 'User not found' })).toBeVisible()
    await expect(page.getByText('There is no user @nobody_here_404.')).toBeVisible()
  })

  test("another user's profile shows Follow and counts, no edit button", async ({ page }, info) => {
    const viewer = uniqueUser(info, 'view')
    const other = { ...uniqueUser(info, 'other'), name: 'Other Person' }
    await registerViaApi(page.request, other)
    await signIn(page, viewer)

    await page.goto(`/u/${other.username.toUpperCase()}`) // lookup is case-insensitive
    await expect(page.getByRole('heading', { name: 'Other Person' })).toBeVisible()
    await expect(page.getByText(`@${other.username}`)).toBeVisible()
    await expect(page.getByRole('img', { name: `Avatar of ${other.username}` })).toHaveText('OP')
    await expect(page.getByRole('button', { name: 'Follow' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    // the email must never be exposed
    await expect(page.getByText(other.email)).toHaveCount(0)

    // Counts come from the follows branch: only asserted when the backend has them
    if (await followEndpointsExist(page.request)) {
      await expect(page.getByRole('definition')).toHaveText(['0', '0'])
      await expect(page.getByText('followers', { exact: true })).toBeVisible()
      await expect(page.getByText('following', { exact: true })).toBeVisible()
    }
  })
})
