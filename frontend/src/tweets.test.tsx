import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, emptyTimeline, mockApi, type Handler } from './test/api'
import { confirmDelete, findDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
let nextId = 1
const created = (content: string) => ({
  status: 201,
  body: { id: nextId++, content, createdAt: '2025-02-01T12:00:00.000Z', author: { id: 1, username: 'alice', name: 'Alice Doe' }, likesCount: 0, likedByMe: false },
})
const okPost: Handler = ({ body }) => created(body.content)

async function compose() {
  return (await screen.findByLabelText('Tweet text')) as HTMLTextAreaElement
}
// userEvent.type is slow for 280 chars; paste is fast and fires the same input event.
async function pasteInto(el: HTMLElement, text: string) {
  await userEvent.click(el)
  await userEvent.paste(text)
}

describe('compose tweet', () => {
  it('is disabled when empty or whitespace-only and starts at 280', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    const box = await compose()
    const post = screen.getByRole('button', { name: 'Post' })
    expect(post).toBeDisabled()
    expect(screen.getByText('280')).toBeInTheDocument()
    await userEvent.type(box, '   ')
    expect(post).toBeDisabled()
  })

  it('shows the live remaining counter', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    await userEvent.type(await compose(), 'hello')
    expect(screen.getByText('275')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled()
  })

  it('allows exactly 280 characters and rejects 281', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    const box = await compose()
    const post = screen.getByRole('button', { name: 'Post' })
    await pasteInto(box, 'a'.repeat(280))
    expect(post).toBeEnabled()
    expect(screen.getByText('0')).toBeInTheDocument()
    await userEvent.paste('a')
    expect(post).toBeDisabled()
    expect(screen.getByText('-1')).toBeInTheDocument()
  })

  it('counts emoji as one code point (280 emoji ok, 281 not)', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    const box = await compose()
    const post = screen.getByRole('button', { name: 'Post' })
    await pasteInto(box, '😀'.repeat(280))
    expect(post).toBeEnabled()
    await userEvent.paste('😀')
    expect(post).toBeDisabled()
  })

  it('POSTs {content}, clears the box and lists the tweet', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline, 'POST /tweets': okPost })
    renderApp('/')
    const box = await compose()
    await userEvent.type(box, 'my first tweet')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))

    const list = await screen.findByRole('list', { name: 'Timeline' })
    expect(within(list).getByText('my first tweet')).toBeInTheDocument()
    expect(box).toHaveValue('')
    const [call] = api.of('POST', '/tweets')
    expect(call.body).toEqual({ content: 'my first tweet' })
    expect(call.init.credentials).toBe('same-origin')
  })

  it('shows server errors and keeps the text', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'POST /tweets': { status: 400, body: { message: ['content must be shorter'] } },
    })
    renderApp('/')
    const box = await compose()
    await userEvent.type(box, 'text')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('content must be shorter')
    expect(box).toHaveValue('text')
  })
})

describe('tweet rendering and deletion', () => {
  it('renders <script> and HTML as plain text, never as markup', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline, 'POST /tweets': okPost })
    renderApp('/')
    const evil = '<script>window.__xss = 1</script><img src=x onerror="window.__xss=2"><b>bold</b>'
    await pasteInto(await compose(), evil)
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))

    const list = await screen.findByRole('list', { name: 'Timeline' })
    expect(within(list).getByText(evil)).toBeInTheDocument()
    expect(list.querySelector('script, img, b')).toBeNull()
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined()
  })

  it('deletes a tweet with DELETE /tweets/:id and removes it from the list', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'POST /tweets': () => ({ ...created('bye') , body: { ...created('bye').body, id: 42 } }),
      'DELETE /tweets/42': { status: 204 },
    })
    renderApp('/')
    await userEvent.type(await compose(), 'bye')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tweet' }))
    await confirmDelete()

    await screen.findByText('Follow people to see their tweets here.')
    expect(screen.queryByText('bye')).toBeNull()
    const [call] = api.of('DELETE', '/tweets/42')
    expect(call.init.credentials).toBe('same-origin')
  })

  it('keeps the tweet and shows the server error when delete fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'POST /tweets': () => ({ ...created('stay'), body: { ...created('stay').body, id: 7 } }),
      'DELETE /tweets/7': { status: 403, body: { message: 'You can only delete your own tweets' } },
    })
    renderApp('/')
    await userEvent.type(await compose(), 'stay')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tweet' }))
    await confirmDelete()
    expect(await within(await findDialog('Delete tweet?')).findByRole('alert')).toHaveTextContent('You can only delete your own tweets')
    expect(screen.getByText('stay')).toBeInTheDocument()
  })
})

describe('navigation', () => {
  it('has a nav with links to home and own profile', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    await compose()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/u/alice')
  })

  it('uses mobile-first layout classes with the sm breakpoint', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    await compose()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav.className).toMatch(/fixed/)
    expect(nav.className).toMatch(/sm:/)
    expect(document.body.innerHTML).toMatch(/sm:hidden/) // top-bar avatar and Post FAB exist only below the sm breakpoint
  })
})
