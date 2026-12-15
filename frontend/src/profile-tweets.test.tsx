import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, mockApi, type Handler } from './test/api'
import { confirmDelete } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const bob = { id: 2, username: 'bob', name: 'Bob Builder', bio: null, createdAt: '2024-12-01T12:00:00.000Z', followersCount: 0, followingCount: 0, isFollowing: false }
const aliceProfile = { ...bob, id: 1, username: 'alice', name: 'Alice Doe' }
const bobAuthor = { id: 2, username: 'bob', name: 'Bob Builder', avatarUrl: null }
const aliceAuthor = { id: 1, username: 'alice', name: 'Alice Doe', avatarUrl: null }

function tweet(id: number, over: Record<string, unknown> = {}) {
  return { id, content: `bob tweet ${id}`, createdAt: '2025-02-01T12:00:00.000Z', author: bobAuthor, imageUrl: null, likesCount: 0, likedByMe: false, ...over }
}
const page = (items: unknown[], nextCursor: string | null = null): Handler => ({ status: 200, body: { items, nextCursor } })
const list = () => screen.findByRole('list', { name: 'Tweets by bob' })
const texts = (ul: HTMLElement) => within(ul).getAllByRole('listitem').map((li) => within(li).getByText(/tweet \d+/).textContent)
const bobRoutes = (tweets: Handler): Record<string, Handler> => ({ 'GET /auth/me': me, 'GET /users/bob': { status: 200, body: bob }, 'GET /users/bob/tweets': tweets })

describe('profile tweet list (S26 b)', () => {
  it('requests GET /users/:username/tweets and renders the tweets newest first, in the order received', async () => {
    const api = mockApi(bobRoutes(page([tweet(3), tweet(2), tweet(1)])))
    renderApp('/u/bob')
    expect(texts(await list())).toEqual(['bob tweet 3', 'bob tweet 2', 'bob tweet 1'])
    expect(api.of('GET', '/users/bob/tweets')).toHaveLength(1)
  })

  it('shows a loading state before the first page arrives', async () => {
    mockApi(bobRoutes(() => new Promise(() => {}) as never))
    renderApp('/u/bob')
    expect(await screen.findByRole('status', { name: 'Loading tweets' })).toBeInTheDocument()
  })

  it('Load more requests the cursor and appends without duplicates; the button disappears on the last page', async () => {
    const api = mockApi(
      bobRoutes(({ url }) =>
        url.includes('cursor=c1')
          ? { status: 200, body: { items: [tweet(2), tweet(1)], nextCursor: null } }
          : { status: 200, body: { items: [tweet(3), tweet(2)], nextCursor: 'c1' } },
      ),
    )
    renderApp('/u/bob')
    const ul = await list()
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(texts(ul)).toEqual(['bob tweet 3', 'bob tweet 2', 'bob tweet 1']))
    expect(api.calls.some((c) => c.path === '/users/bob/tweets?cursor=c1')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('shows "No tweets yet" and no Load more when the user has no tweets', async () => {
    mockApi(bobRoutes(page([])))
    renderApp('/u/bob')
    expect(await screen.findByText('No tweets yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('shows the error and retries the first page', async () => {
    let n = 0
    const api = mockApi(bobRoutes(() => (++n === 1 ? { status: 500, body: { message: 'boom' } } : { status: 200, body: { items: [tweet(1)], nextCursor: null } })))
    renderApp('/u/bob')
    expect(await screen.findByText('boom')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(texts(await list())).toEqual(['bob tweet 1'])
    expect(api.of('GET', '/users/bob/tweets')).toHaveLength(2)
  })

  it('like toggles optimistically and sends POST', async () => {
    const api = mockApi({ ...bobRoutes(page([tweet(1, { likesCount: 4 })])), 'POST /tweets/1/like': { status: 204 } })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Like' }))
    const liked = await screen.findByRole('button', { name: 'Unlike' })
    expect(liked).toHaveAttribute('aria-pressed', 'true')
    expect(liked).toHaveTextContent('5')
    expect(api.of('POST', '/tweets/1/like')).toHaveLength(1)
  })

  it('unlike sends DELETE', async () => {
    const api = mockApi({ ...bobRoutes(page([tweet(1, { likesCount: 4, likedByMe: true })])), 'DELETE /tweets/1/like': { status: 204 } })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Unlike' }))
    expect(await screen.findByRole('button', { name: 'Like' })).toHaveTextContent('3')
    expect(api.of('DELETE', '/tweets/1/like')).toHaveLength(1)
  })

  it('rolls back the like and shows the error when the request fails', async () => {
    mockApi({ ...bobRoutes(page([tweet(1, { likesCount: 4 })])), 'POST /tweets/1/like': { status: 500, body: { message: 'like failed' } } })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Like' }))
    expect(await screen.findByText('like failed')).toBeInTheDocument()
    const btn = screen.getByRole('button', { name: 'Like' })
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    expect(btn).toHaveTextContent('4')
  })

  it("deletes the viewer's own tweet from their profile", async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/alice': { status: 200, body: aliceProfile },
      'GET /users/alice/tweets': page([tweet(2, { author: aliceAuthor, content: 'alice tweet 2' }), tweet(1, { author: aliceAuthor, content: 'alice tweet 1' })]),
      'DELETE /tweets/2': { status: 204 },
    })
    renderApp('/u/alice')
    const ul = await screen.findByRole('list', { name: 'Tweets by alice' })
    await userEvent.click(within(within(ul).getAllByRole('listitem')[0]).getByRole('button', { name: 'Delete tweet' }))
    await confirmDelete()
    await waitFor(() => expect(texts(ul)).toEqual(['alice tweet 1']))
    expect(api.of('DELETE', '/tweets/2')).toHaveLength(1)
  })

  it("has no delete button on another user's tweets", async () => {
    mockApi(bobRoutes(page([tweet(1)])))
    renderApp('/u/bob')
    await list()
    expect(screen.queryByRole('button', { name: 'Delete tweet' })).toBeNull()
  })

  it('does not request tweets when the profile is not found', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /users/ghost': { status: 404, body: { message: 'User not found' } } })
    renderApp('/u/ghost')
    expect(await screen.findByText('User not found')).toBeInTheDocument()
    expect(api.of('GET', '/users/ghost/tweets')).toHaveLength(0)
  })

  it('the Joined label is in English', async () => {
    mockApi(bobRoutes(page([])))
    renderApp('/u/bob')
    expect(await screen.findByText('Joined December 2024')).toBeInTheDocument()
  })
})
