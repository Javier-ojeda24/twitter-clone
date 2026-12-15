import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, mockApi, type Handler } from './test/api'
import { confirmDelete, findDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const bob = { id: 2, username: 'bob', name: 'Bob Roe' }
const aliceAuthor = { id: 1, username: 'alice', name: 'Alice Doe' }

function tweet(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    content: `tweet number ${id}`,
    createdAt: '2025-02-01T12:00:00.000Z',
    author: bob,
    likesCount: 0,
    likedByMe: false,
    ...over,
  }
}
const page = (items: unknown[], nextCursor: string | null = null): Handler => ({ status: 200, body: { items, nextCursor } })
const created: Handler = ({ body }) => ({
  status: 201,
  body: { id: 9, content: body.content, createdAt: '2025-02-02T12:00:00.000Z', author: aliceAuthor, likesCount: 0, likedByMe: false },
})

async function timeline() {
  return screen.findByRole('list', { name: 'Timeline' })
}

describe('timeline (Home)', () => {
  it('requests GET /timeline and renders the tweets in the order received (newest first)', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': page([tweet(3), tweet(2), tweet(1)]) })
    renderApp('/')
    const items = within(await timeline()).getAllByRole('listitem')
    expect(items.map((li) => within(li).getByText(/^tweet number/).textContent)).toEqual(['tweet number 3', 'tweet number 2', 'tweet number 1'])
    expect(api.of('GET', '/timeline')).toHaveLength(1)
    expect(api.calls.find((c) => c.path.startsWith('/timeline'))!.init.credentials).toBe('same-origin')
  })

  it('shows author name linking to /u/:username, @username, relative time and the text content', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([tweet(1)]) })
    renderApp('/')
    const item = within(await timeline()).getByRole('listitem')
    expect(within(item).getByRole('link', { name: /Bob Roe/ })).toHaveAttribute('href', '/u/bob')
    expect(within(item).getByText('@bob')).toBeInTheDocument()
    expect(item.querySelector('time')).toHaveAttribute('datetime', '2025-02-01T12:00:00.000Z')
    expect(within(item).getByText('tweet number 1')).toBeInTheDocument()
  })

  it('renders HTML content as text, never as markup', async () => {
    const evil = '<img src=x onerror="window.__xss=1"><b>bold</b>'
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([tweet(1, { content: evil })]) })
    renderApp('/')
    const list = await timeline()
    expect(within(list).getByText(evil)).toBeInTheDocument()
    expect(list.querySelector('img, b')).toBeNull()
  })

  it('shows a loading state before the first page arrives', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': () => new Promise(() => {}) as never })
    renderApp('/')
    expect(await screen.findByRole('status', { name: 'Loading timeline' })).toBeInTheDocument()
  })

  it('shows the empty state and no Load more when there are no tweets', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([]) })
    renderApp('/')
    expect(await screen.findByText('Follow people to see their tweets here.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('shows the error and retries the first page', async () => {
    let calls = 0
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': () => (++calls === 1 ? { status: 500, body: { message: 'boom' } } : { status: 200, body: { items: [tweet(1)], nextCursor: null } }),
    })
    renderApp('/')
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('tweet number 1')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(api.of('GET', '/timeline')).toHaveLength(2)
  })

  it('Load more requests the page after nextCursor, appends it and hides the button on the last page', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': ({ url }) =>
        url.includes('cursor=abc%3D1') ? { status: 200, body: { items: [tweet(1)], nextCursor: null } } : { status: 200, body: { items: [tweet(2)], nextCursor: 'abc=1' } },
    })
    renderApp('/')
    await screen.findByText('tweet number 2')
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('tweet number 1')
    const texts = within(await timeline()).getAllByText(/^tweet number/).map((n) => n.textContent)
    expect(texts).toEqual(['tweet number 2', 'tweet number 1'])
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    expect(api.calls.filter((c) => c.path.startsWith('/timeline')).map((c) => c.path)).toEqual(['/timeline', '/timeline?cursor=abc%3D1'])
  })

  it('keeps the loaded tweets and shows an error when Load more fails, then retries', async () => {
    let fail = true
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': ({ url }) => {
        if (!url.includes('cursor=')) return { status: 200, body: { items: [tweet(2)], nextCursor: 'c1' } }
        if (fail) return { status: 500, body: { message: 'page failed' } }
        return { status: 200, body: { items: [tweet(1)], nextCursor: null } }
      },
    })
    renderApp('/')
    await screen.findByText('tweet number 2')
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('page failed')
    expect(screen.getByText('tweet number 2')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('tweet number 1')).toBeInTheDocument()
  })

  it('prepends a tweet posted from the composer', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([tweet(5)]), 'POST /tweets': created })
    renderApp('/')
    await screen.findByText('tweet number 5')
    await userEvent.type(screen.getByLabelText('Tweet text'), 'fresh one')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await screen.findByText('fresh one')
    const texts = within(await timeline()).getAllByText(/^(tweet number|fresh)/).map((n) => n.textContent)
    expect(texts).toEqual(['fresh one', 'tweet number 5'])
  })

  it('shows a posted tweet even when the first page was empty (empty state disappears)', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([]), 'POST /tweets': created })
    renderApp('/')
    await screen.findByText('Follow people to see their tweets here.')
    await userEvent.type(screen.getByLabelText('Tweet text'), 'first ever')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await screen.findByText('first ever')
    expect(screen.queryByText('Follow people to see their tweets here.')).toBeNull()
  })
})

describe('delete own tweet from the timeline', () => {
  const mine = tweet(7, { content: 'my own', author: aliceAuthor })

  it('offers delete only on own tweets', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([mine, tweet(2)]) })
    renderApp('/')
    const items = within(await timeline()).getAllByRole('listitem')
    expect(within(items[0]).getByRole('button', { name: 'Delete tweet' })).toBeInTheDocument()
    expect(within(items[1]).queryByRole('button', { name: 'Delete tweet' })).toBeNull()
  })

  it('DELETE /tweets/:id removes it from the list', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': page([mine, tweet(2)]), 'DELETE /tweets/7': { status: 204 } })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tweet' }))
    await confirmDelete()
    await waitFor(() => expect(screen.queryByText('my own')).toBeNull())
    expect(screen.getByText('tweet number 2')).toBeInTheDocument()
    expect(api.of('DELETE', '/tweets/7')[0].init.credentials).toBe('same-origin')
  })

  it('keeps the tweet and shows the server error when delete fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': page([mine]),
      'DELETE /tweets/7': { status: 403, body: { message: 'You can only delete your own tweets' } },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tweet' }))
    await confirmDelete()
    expect(await within(await findDialog('Delete tweet?')).findByRole('alert')).toHaveTextContent('You can only delete your own tweets')
    expect(screen.getByText('my own')).toBeInTheDocument()
  })
})

describe('likes', () => {
  const liked = (n: number, by: boolean) => tweet(1, { likesCount: n, likedByMe: by })

  it('shows a visible counter and a toggle button reflecting likedByMe', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([liked(3, false), tweet(2, { likesCount: 1, likedByMe: true })]) })
    renderApp('/')
    const [a, b] = within(await timeline()).getAllByRole('listitem')
    const like = within(a).getByRole('button', { name: 'Like' })
    expect(like).toHaveAttribute('aria-pressed', 'false')
    expect(like).toHaveTextContent('3')
    const unlike = within(b).getByRole('button', { name: 'Unlike' })
    expect(unlike).toHaveAttribute('aria-pressed', 'true')
    expect(unlike).toHaveTextContent('1')
  })

  it('like: optimistic +1 and POST /tweets/:id/like', async () => {
    let release: () => void = () => {}
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': page([liked(3, false)]),
      'POST /tweets/1/like': () => new Promise((r) => (release = () => r({ status: 204 }))),
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Like' }))
    const unlike = screen.getByRole('button', { name: 'Unlike' }) // already flipped while the request is pending
    expect(unlike).toHaveAttribute('aria-pressed', 'true')
    expect(unlike).toHaveTextContent('4')
    release()
    await waitFor(() => expect(api.of('POST', '/tweets/1/like')).toHaveLength(1))
    expect(screen.getByRole('button', { name: 'Unlike' })).toHaveTextContent('4')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('unlike: optimistic -1 and DELETE /tweets/:id/like', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': page([liked(3, true)]), 'DELETE /tweets/1/like': { status: 204 } })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Unlike' }))
    const like = await screen.findByRole('button', { name: 'Like' })
    expect(like).toHaveAttribute('aria-pressed', 'false')
    expect(like).toHaveTextContent('2')
    await waitFor(() => expect(api.of('DELETE', '/tweets/1/like')).toHaveLength(1))
  })

  it('rolls back the like and shows an error when the request fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': page([liked(3, false)]),
      'POST /tweets/1/like': { status: 404, body: { message: 'Tweet not found' } },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Like' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tweet not found')
    const like = screen.getByRole('button', { name: 'Like' })
    expect(like).toHaveAttribute('aria-pressed', 'false')
    expect(like).toHaveTextContent('3')
  })

  it('rolls back the unlike and shows an error when the request fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': page([liked(3, true)]),
      'DELETE /tweets/1/like': { status: 500, body: { message: 'nope' } },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Unlike' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nope')
    const unlike = screen.getByRole('button', { name: 'Unlike' })
    expect(unlike).toHaveAttribute('aria-pressed', 'true')
    expect(unlike).toHaveTextContent('3')
  })

  it('a tweet posted by me starts with 0 likes, not liked', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': page([]), 'POST /tweets': created })
    renderApp('/')
    await userEvent.type(await screen.findByLabelText('Tweet text'), 'mine')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    const like = await screen.findByRole('button', { name: 'Like' })
    expect(like).toHaveTextContent('0')
  })
})
