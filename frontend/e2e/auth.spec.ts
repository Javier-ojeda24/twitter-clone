import { expect, test } from '@playwright/test'
import { registerViaApi, uniqueUser } from './helpers'

test.describe('authentication flow (S6)', () => {
  test('register -> login -> reload keeps session -> logout -> protected route redirects', async ({ page }, info) => {
    const user = uniqueUser(info, 'auth')

    // Anonymous visit to a protected route goes to /login
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)

    await page.getByRole('link', { name: 'Register' }).click()
    await expect(page).toHaveURL(/\/register$/)
    await page.getByLabel('Email', { exact: true }).fill(user.email)
    await page.getByLabel('Username', { exact: true }).fill(user.username)
    await page.getByLabel('Name', { exact: true }).fill(user.name)
    await page.getByLabel('Password', { exact: true }).fill(user.password)
    await page.getByRole('button', { name: 'Create account' }).click()

    // Registration creates NO session: back to login with a notice
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('status')).toHaveText('Account created. Log in to continue.')

    await page.getByLabel('Email or username', { exact: true }).fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill(user.password)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'Home' })).toBeAttached()
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()

    // The HttpOnly cookie survives a reload and is invisible to JS
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    expect(await page.evaluate(() => document.cookie)).not.toContain('sid')
    const sid = (await page.context().cookies()).find((c) => c.name === 'sid')
    expect(sid?.httpOnly).toBe(true)

    // A logged-in user is kept away from the guest pages
    await page.goto('/login')
    await expect(page).toHaveURL(/\/$/)

    await page.getByRole('button', { name: 'Log out' }).click()
    await expect(page).toHaveURL(/\/login$/)

    // Session is really gone server-side, not just in React state
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
    await page.goto(`/u/${user.username}`)
    await expect(page).toHaveURL(/\/login$/)
    expect((await page.request.get('/api/auth/me')).status()).toBe(401)
  })

  test('login also works with the username', async ({ page }, info) => {
    const user = uniqueUser(info, 'byname')
    await registerViaApi(page.request, user)
    await page.goto('/login')
    await page.getByLabel('Email or username', { exact: true }).fill(user.username)
    await page.getByLabel('Password', { exact: true }).fill(user.password)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  })

  test('wrong password shows the generic error and stays on /login', async ({ page }, info) => {
    const user = uniqueUser(info, 'wrongpw')
    await registerViaApi(page.request, user)
    await page.goto('/login')
    await page.getByLabel('Email or username', { exact: true }).fill(user.username)
    await page.getByLabel('Password', { exact: true }).fill('not-the-password')
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('alert')).toHaveText('Invalid credentials')
    await expect(page).toHaveURL(/\/login$/)

    // An unknown user gets the very same message (no user enumeration)
    await page.getByLabel('Email or username', { exact: true }).fill(`ghost_${user.username}`)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('alert')).toHaveText('Invalid credentials')
  })

  test('duplicate email shows the 409 message', async ({ page }, info) => {
    const user = uniqueUser(info, 'dup')
    await registerViaApi(page.request, user)
    const other = uniqueUser(info, 'dup2')
    await page.goto('/register')
    await page.getByLabel('Email', { exact: true }).fill(user.email.toUpperCase()) // emails are case-insensitive
    await page.getByLabel('Username', { exact: true }).fill(other.username)
    await page.getByLabel('Name', { exact: true }).fill(other.name)
    await page.getByLabel('Password', { exact: true }).fill(other.password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText('Email already registered')
    await expect(page).toHaveURL(/\/register$/)
  })

  test('duplicate username shows the 409 message', async ({ page }, info) => {
    const user = uniqueUser(info, 'dupu')
    await registerViaApi(page.request, user)
    const other = uniqueUser(info, 'dupu2')
    await page.goto('/register')
    await page.getByLabel('Email', { exact: true }).fill(other.email)
    await page.getByLabel('Username', { exact: true }).fill(user.username)
    await page.getByLabel('Name', { exact: true }).fill(other.name)
    await page.getByLabel('Password', { exact: true }).fill(other.password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText('Username already taken')
  })

  test('client-side validation blocks a short password without calling the API', async ({ page }, info) => {
    const user = uniqueUser(info, 'short')
    let registerCalls = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/api/auth/register')) registerCalls += 1
    })
    await page.goto('/register')
    await page.getByLabel('Email', { exact: true }).fill(user.email)
    await page.getByLabel('Username', { exact: true }).fill(user.username)
    await page.getByLabel('Name', { exact: true }).fill(user.name)
    await page.getByLabel('Password', { exact: true }).fill('short')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Password must be 8-128 characters.')).toBeVisible()
    expect(registerCalls).toBe(0)
  })
})
