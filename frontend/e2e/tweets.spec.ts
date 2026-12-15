import { expect, test } from '@playwright/test'
import { confirmDelete, signIn, uniqueUser } from './helpers'

const LIST = 'Timeline'

test.describe('compose tweet', () => {
  test('post, see it in the timeline, delete it', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'tw'))
    const box = page.getByRole('textbox', { name: 'Tweet text' })
    const post = page.getByRole('button', { name: 'Post' })
    const list = page.getByRole('list', { name: LIST })
    const text = 'Hello from Playwright'

    await expect(post).toBeDisabled()
    await box.fill(text)
    await expect(page.locator('#tweet-counter')).toHaveText(String(280 - text.length))
    await post.click()

    await expect(list.getByText(text)).toBeVisible()
    await expect(box).toHaveValue('')
    await expect(page.locator('#tweet-counter')).toHaveText('280')

    await list.getByRole('button', { name: 'Delete tweet' }).click()
    await confirmDelete(page)
    await expect(page.getByText(text)).toHaveCount(0)
    await expect(page.getByText('Follow people to see their tweets here.')).toBeVisible()
  })

  test('counter and Post button at 280 vs 281 characters, emoji count once', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'cnt'))
    const box = page.getByRole('textbox', { name: 'Tweet text' })
    const post = page.getByRole('button', { name: 'Post' })
    const counter = page.locator('#tweet-counter')
    const emoji = String.fromCodePoint(0x1f600)

    await box.fill('a'.repeat(280))
    await expect(counter).toHaveText('0')
    await expect(post).toBeEnabled()
    await box.fill('a'.repeat(281))
    await expect(counter).toHaveText('-1')
    await expect(post).toBeDisabled()

    // An emoji is ONE character (code points), not two UTF-16 units: 279 + 1 emoji = 280
    await box.fill('a'.repeat(279) + emoji)
    await expect(counter).toHaveText('0')
    await expect(post).toBeEnabled()
    await box.fill('a'.repeat(280) + emoji)
    await expect(counter).toHaveText('-1')
    await expect(post).toBeDisabled()

    // The 280-code-point tweet with an emoji is accepted by the real backend
    await box.fill('b'.repeat(279) + emoji)
    await post.click()
    await expect(page.getByRole('list', { name: LIST }).getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('whitespace-only text cannot be posted', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'ws'))
    await page.getByRole('textbox', { name: 'Tweet text' }).fill('   \n  ')
    await expect(page.getByRole('button', { name: 'Post' })).toBeDisabled()
  })

  test('HTML in a tweet is rendered as text (no XSS)', async ({ page }, info) => {
    await signIn(page, uniqueUser(info, 'xss'))
    const dialogs: string[] = []
    page.on('dialog', async (d) => {
      dialogs.push(d.message())
      await d.dismiss()
    })
    const payload = '<img src=x onerror=alert(1)><script>alert(2)</script>'
    await page.getByRole('textbox', { name: 'Tweet text' }).fill(payload)
    await page.getByRole('button', { name: 'Post' }).click()

    const list = page.getByRole('list', { name: LIST })
    await expect(list.getByText(payload, { exact: true })).toBeVisible()
    await expect(list.locator('img, script')).toHaveCount(0)
    // let a would-be onerror handler fire: wait for the network to settle, not an arbitrary sleep
    await page.waitForLoadState('networkidle')
    expect(dialogs).toEqual([])
  })
})
