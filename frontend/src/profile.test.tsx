import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, mockApi, type Handler } from './test/api'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const bob = {
  id: 2,
  username: 'bob',
  name: 'Bob Builder',
  bio: 'Can we fix it?',
  createdAt: '2024-06-01T00:00:00.000Z',
  followersCount: 3,
  followingCount: 5,
}
const emptyList = { status: 200, body: { items: [], nextCursor: null } }

function follows(state: { following: boolean }): Record<string, Handler> {
  return {
    'GET /users/alice/following': () => ({
      status: 200,
      body: {
        items: state.following ? [{ id: 2, username: 'bob', name: 'Bob', bio: null, followedAt: 'x' }] : [],
        nextCursor: null,
      },
    }),
    'GET /users/bob': () => ({
      status: 200,
      body: { ...bob, followersCount: bob.followersCount + (state.following ? 1 : 0) },
    }),
    'POST /users/bob/follow': () => {
      state.following = true
      return { status: 204 }
    },
    'DELETE /users/bob/follow': () => {
      state.following = false
      return { status: 204 }
    },
  }
}

describe('profile page', () => {
  it('renders another user with initials avatar, counts and date', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/bob': { status: 200, body: bob }, 'GET /users/alice/following': emptyList })
    renderApp('/u/bob')
    expect(await screen.findByRole('heading', { name: 'Bob Builder' })).toBeInTheDocument()
    expect(screen.getByText('@bob')).toBeInTheDocument()
    expect(screen.getByText('Can we fix it?')).toBeInTheDocument()
    expect(screen.getByText(/Joined/)).toHaveTextContent('2024')
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('followers')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    const avatar = screen.getByRole('img', { name: 'Avatar of bob' })
    expect(avatar).toHaveTextContent('BB')
    expect(document.querySelector('img')).toBeNull() // no image fetching
  })

  it('omits counts when the server does not send them', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /users/bob': { status: 200, body: { ...bob, followersCount: undefined, followingCount: undefined } },
      'GET /users/alice/following': emptyList,
    })
    renderApp('/u/bob')
    await screen.findByRole('heading', { name: 'Bob Builder' })
    expect(screen.queryByText('followers')).toBeNull()
  })

  it('shows a 404 state for unknown users', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/ghost': { status: 404, body: { message: 'User not found' } } })
    renderApp('/u/ghost')
    expect(await screen.findByText('User not found')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /follow/i })).toBeNull()
  })

  it('own profile: no follow button, edit form sends PATCH /users/me and updates the page', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/alice': { status: 200, body: { ...alice, email: undefined, followersCount: 0, followingCount: 0 } },
      'PATCH /users/me': ({ body }) => ({ status: 200, body: { ...alice, ...body } }),
    })
    renderApp('/u/alice')
    await screen.findByRole('heading', { name: 'Alice Doe' })
    expect(screen.queryByRole('button', { name: /follow/i })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Alice B')
    const bio = screen.getByLabelText('Bio')
    await userEvent.clear(bio)
    await userEvent.type(bio, 'New bio')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('heading', { name: 'Alice B' })).toBeInTheDocument()
    expect(screen.getByText('New bio')).toBeInTheDocument()
    const [call] = api.of('PATCH', '/users/me')
    expect(call.body).toEqual({ name: 'Alice B', bio: 'New bio' })
    expect(call.init.credentials).toBe('same-origin')
  })

  it('edit form validates bio max 160 and name required without calling the API', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: alice } })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }))
    const bio = screen.getByLabelText('Bio')
    await userEvent.clear(bio)
    await userEvent.click(bio)
    await userEvent.paste('b'.repeat(161))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Bio must be at most 160/)).toBeInTheDocument()
    expect(api.of('PATCH', '/users/me')).toHaveLength(0)
  })

  it('edit form shows server errors', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /users/alice': { status: 200, body: alice },
      'PATCH /users/me': { status: 400, body: { message: ['name must be shorter'] } },
    })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('name must be shorter')
  })
})

describe('follow button', () => {
  it('shows Follow when not following, POSTs, flips to Unfollow and refreshes the counts', async () => {
    const state = { following: false }
    const api = mockApi({ 'GET /auth/me': me, ...follows(state) })
    renderApp('/u/bob')
    const button = await screen.findByRole('button', { name: 'Follow' })
    expect(screen.getByText('3')).toBeInTheDocument()

    await userEvent.click(button)
    expect(await screen.findByRole('button', { name: 'Unfollow' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('4')).toBeInTheDocument())
    const [call] = api.of('POST', '/users/bob/follow')
    expect(call.init.credentials).toBe('same-origin')
    expect(call.init.body).toBeUndefined()
  })

  it('shows Unfollow when already following and DELETEs', async () => {
    const state = { following: true }
    const api = mockApi({ 'GET /auth/me': me, ...follows(state) })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Unfollow' }))
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeInTheDocument()
    expect(api.of('DELETE', '/users/bob/follow')).toHaveLength(1)
    await waitFor(() => expect(screen.getByText('3')).toBeInTheDocument())
  })

  it('looks for the follow state through the following list of the viewer, following pages', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/bob': { status: 200, body: bob },
      'GET /users/alice/following': { status: 200, body: { items: [{ id: 9, username: 'zed' }], nextCursor: 'c1' } },
      'GET /users/alice/following?limit=50&cursor=c1': {
        status: 200,
        body: { items: [{ id: 2, username: 'Bob' }], nextCursor: null },
      },
    })
    renderApp('/u/bob')
    expect(await screen.findByRole('button', { name: 'Unfollow' })).toBeInTheDocument()
    expect(api.calls.map((c) => c.path)).toContain('/users/alice/following?limit=50&cursor=c1')
  })

  it('rolls back and shows the server error when the request fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /users/bob': { status: 200, body: bob },
      'GET /users/alice/following': emptyList,
      'POST /users/bob/follow': { status: 404, body: { message: 'User not found' } },
    })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('User not found')
    expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument()
  })

  it('keeps the new state and adjusts the counts locally when the refresh after follow fails', async () => {
    let profileCalls = 0
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/bob': () => (++profileCalls === 1 ? { status: 200, body: bob } : { status: 500, body: { message: 'boom' } }),
      'GET /users/alice/following': emptyList,
      'POST /users/bob/follow': { status: 204 },
    })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }))
    expect(await screen.findByRole('button', { name: 'Unfollow' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('4')).toBeInTheDocument()) // 3 + 1, locally
    expect(screen.queryByRole('alert')).toBeNull() // not a blocking error
    expect(screen.getByRole('status')).toHaveTextContent(/counts may be out of date/i)
    expect(api.of('POST', '/users/bob/follow')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Unfollow' })).toBeEnabled()
  })

  it('keeps the new state and adjusts the counts locally when the refresh after unfollow fails', async () => {
    let profileCalls = 0
    mockApi({
      'GET /auth/me': me,
      'GET /users/bob': () => (++profileCalls === 1 ? { status: 200, body: bob } : { status: 500, body: { message: 'boom' } }),
      'GET /users/alice/following': { status: 200, body: { items: [{ id: 2, username: 'bob' }], nextCursor: null } },
      'DELETE /users/bob/follow': { status: 204 },
    })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Unfollow' }))
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument()) // 3 - 1, locally
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not show Follow as if known when the following list cannot be read; Retry recovers', async () => {
    let scans = 0
    mockApi({
      'GET /auth/me': me,
      'GET /users/bob': { status: 200, body: bob },
      'GET /users/alice/following': () =>
        ++scans === 1 ? { status: 500, body: { message: 'boom' } } : { status: 200, body: { items: [{ id: 2, username: 'bob' }], nextCursor: null } },
    })
    renderApp('/u/bob')
    expect(await screen.findByRole('button', { name: /status unknown/i })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Bob Builder' })).toBeInTheDocument() // no logout/redirect for a non-401 failure
    expect(screen.getByText(/could not check/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Unfollow' })).toBeInTheDocument()
  })
})
