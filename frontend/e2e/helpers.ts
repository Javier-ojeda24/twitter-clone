import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'

export type TestUser = { email: string; username: string; name: string; password: string }

let counter = 0

/** Unique per test and per worker, so tests never collide on the shared DB. Username: 3-20 chars [A-Za-z0-9_]. */
export function uniqueUser(info: TestInfo, label = 'u'): TestUser {
  counter += 1
  const id = `${Date.now().toString(36)}${info.workerIndex}${info.parallelIndex}${counter}`.slice(-10)
  const username = `${label.slice(0, 6)}_${id}`
  return { email: `${username}@example.test`, username, name: `Test ${label}`, password: 'S3cret-pass!' }
}

export async function registerViaApi(request: APIRequestContext, user: TestUser): Promise<void> {
  const res = await request.post('/api/auth/register', { data: user })
  expect(res.status(), await res.text()).toBe(201)
}

/** Register through the API and log in through the UI. */
export async function signIn(page: Page, user: TestUser): Promise<void> {
  await registerViaApi(page.request, user)
  await page.goto('/login')
  await page.getByLabel('Email or username', { exact: true }).fill(user.username)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}

/** Log in through the API (cookie lands in the page's context): fast path for tests that are not about login. */
export async function loginViaApi(page: Page, user: TestUser): Promise<void> {
  const res = await page.request.post('/api/auth/login', { data: { identifier: user.username, password: user.password } })
  expect(res.status(), await res.text()).toBe(200)
}

/** Log out through whichever control the layout shows: bottom-bar button (< 640) or the rail account menu (>= 640). */
export async function logOut(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: /^Account menu/ })
  if (await menu.isVisible()) {
    await menu.click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
  } else {
    await page.getByRole('button', { name: 'Log out' }).click()
  }
}
