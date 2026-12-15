import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, emptyTimeline, mockApi, type Handler } from './test/api'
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

function follows(state: { following: boolean }): Record<string, Handler> {
  return {
    'GET /users/bob/tweets': emptyTimeline,
    'GET /users/bob': () => ({
      status: 200,
      body: { ...bob, isFollowing: state.following, followersCount: bob.followersCount + (state.following ? 1 : 0) },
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
    mockApi({ 'GET /auth/me': me, 'GET /users/bob/tweets': emptyTimeline, 'GET /users/bob': { status: 200, body: bob } })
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
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': { status: 200, body: { ...bob, followersCount: undefined, followingCount: undefined } },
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
      'GET /users/alice/tweets': emptyTimeline,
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
    const api = mockApi({ 'GET /auth/me': me, 'GET /users/alice/tweets': emptyTimeline, 'GET /users/alice': { status: 200, body: alice } })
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
      'GET /users/alice/tweets': emptyTimeline,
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

  it('takes the follow state from profile.isFollowing without scanning /following', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': { status: 200, body: { ...bob, isFollowing: true } },
    })
    renderApp('/u/bob')
    expect(await screen.findByRole('button', { name: 'Unfollow' })).toBeInTheDocument()
    expect(api.calls.filter((c) => c.path.includes('/following'))).toHaveLength(0)
  })

  it('does not let a late follow refresh overwrite the profile the user navigated to', async () => {
    let release: (r: { status: number; body: unknown }) => void = () => {}
    let bobCalls = 0
    mockApi({
      'GET /auth/me': me,
      'GET /users/alice/tweets': emptyTimeline,
      'GET /users/alice': { status: 200, body: { ...alice, email: undefined, followersCount: 0, followingCount: 0, isFollowing: false } },
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': () =>
        ++bobCalls === 1
          ? { status: 200, body: { ...bob, isFollowing: false } }
          : new Promise((resolve) => (release = resolve)),
      'POST /users/bob/follow': { status: 204 },
    })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(bobCalls).toBe(2)) // refresh in flight
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))
    expect(await screen.findByRole('heading', { name: 'Alice Doe' })).toBeInTheDocument()

    release({ status: 200, body: { ...bob, isFollowing: true, followersCount: 4 } })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByRole('heading', { name: 'Alice Doe' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Bob Builder' })).toBeNull()
  })

  it('rolls back and shows the server error when the request fails', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': { status: 200, body: bob },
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
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': () => (++profileCalls === 1 ? { status: 200, body: bob } : { status: 500, body: { message: 'boom' } }),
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
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': () =>
        ++profileCalls === 1 ? { status: 200, body: { ...bob, isFollowing: true } } : { status: 500, body: { message: 'boom' } },
      'DELETE /users/bob/follow': { status: 204 },
    })
    renderApp('/u/bob')
    await userEvent.click(await screen.findByRole('button', { name: 'Unfollow' }))
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument()) // 3 - 1, locally
    expect(screen.queryByRole('alert')).toBeNull()
  })

})
