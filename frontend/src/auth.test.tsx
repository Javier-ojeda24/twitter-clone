import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigationType } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App'
import { alice, emptyTimeline, mockApi } from './test/api'
import { renderApp } from './test/renderApp'

const unauth = { status: 401, body: { message: 'Unauthorized' } }

describe('route protection', () => {
  it('redirects to /login when unauthenticated', async () => {
    mockApi({ 'GET /auth/me': unauth })
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('redirects protected profile to /login when unauthenticated', async () => {
    mockApi({ 'GET /auth/me': unauth })
    renderApp('/u/bob')
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it.each(['/login', '/register'])('redirects a logged-in user from %s home', async (path) => {
    mockApi({ 'GET /auth/me': { status: 200, body: alice } })
    renderApp(path)
    expect(await screen.findByLabelText('Tweet text')).toBeInTheDocument()
  })

  it('calls GET /api/auth/me with same-origin credentials on load', async () => {
    const api = mockApi({ 'GET /auth/me': unauth })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Log in' })
    const [call] = api.of('GET', '/auth/me')
    expect(call.init.credentials).toBe('same-origin')
  })

  it('returns to the login screen when an API call answers 401 (expired session)', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: alice },
      'POST /tweets': { status: 401, body: { message: 'Unauthorized' } },
    })
    renderApp('/')
    await userEvent.type(await screen.findByLabelText('Tweet text'), 'hi')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })
})

describe('login', () => {
  it('logs in with identifier + password and goes home', async () => {
    let logged = false
    const api = mockApi({
      'GET /auth/me': () => (logged ? { status: 200, body: alice } : unauth),
      'POST /auth/login': () => {
        logged = true
        return { status: 200, body: alice }
      },
    })
    renderApp('/login')
    await userEvent.type(await screen.findByLabelText('Email or username'), 'alice')
    await userEvent.type(screen.getByLabelText('Password'), 'password1')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByLabelText('Tweet text')).toBeInTheDocument()
    const [call] = api.of('POST', '/auth/login')
    expect(call.body).toEqual({ identifier: 'alice', password: 'password1' })
    expect(call.init.credentials).toBe('same-origin')
    expect((call.init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  it('shows the generic server message on 401 and stays on login', async () => {
    mockApi({
      'GET /auth/me': unauth,
      'POST /auth/login': { status: 401, body: { message: 'Invalid credentials' } },
    })
    renderApp('/login')
    await userEvent.type(await screen.findByLabelText('Email or username'), 'alice')
    await userEvent.type(screen.getByLabelText('Password'), 'wrongpass')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid credentials')
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('does not call the API when fields are empty', async () => {
    const api = mockApi({ 'GET /auth/me': unauth })
    renderApp('/login')
    await userEvent.click(await screen.findByRole('button', { name: 'Log in' }))
    expect(api.of('POST', '/auth/login')).toHaveLength(0)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

const logoutDialog = () => screen.findByRole('alertdialog', { name: 'Log out?' })

describe('logout', () => {
  it('asks for confirmation, then POSTs /auth/logout and returns to login', async () => {
    let logged = true
    const api = mockApi({
      'GET /auth/me': () => (logged ? { status: 200, body: alice } : unauth),
      'POST /auth/logout': () => {
        logged = false
        return { status: 204 }
      },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))
    expect(api.of('POST', '/auth/logout')).toHaveLength(0)
    await userEvent.click(within(await logoutDialog()).getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(api.of('POST', '/auth/logout')).toHaveLength(1)
    await waitFor(() => expect(api.of('POST', '/auth/logout')[0].init.credentials).toBe('same-origin'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('logout failure', () => {
  it('keeps the user signed in and the dialog open with the error when POST /auth/logout fails; a retry can succeed', async () => {
    let fail = true
    const api = mockApi({
      'GET /auth/me': () => (fail ? { status: 200, body: alice } : unauth),
      'GET /timeline': emptyTimeline,
      'POST /auth/logout': () => {
        if (fail) return { status: 500, body: { message: 'boom' } }
        return { status: 204 }
      },
    })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))
    const dialog = await logoutDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log out' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not log out. Please try again.')
    expect(api.of('POST', '/auth/logout')).toHaveLength(1)
    expect(screen.getByRole('alertdialog', { name: 'Log out?' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Log out' })).toBeEnabled()
    expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull()

    fail = false
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(api.of('POST', '/auth/logout')).toHaveLength(2)
  })
})

describe('post-login landing (S27b)', () => {
  const bob = { id: 2, username: 'bob', name: 'Bob Builder', bio: null, createdAt: '2024-06-01T00:00:00.000Z', followersCount: 0, followingCount: 0, isFollowing: false }
  function handlers() {
    let signedIn = false
    return {
      'GET /auth/me': () => (signedIn ? { status: 200, body: alice } : unauth),
      'GET /timeline': emptyTimeline,
      'GET /users/bob/tweets': emptyTimeline,
      'POST /auth/login': () => {
        signedIn = true
        return { status: 200, body: alice }
      },
      'POST /auth/logout': () => {
        signedIn = false
        return { status: 204 }
      },
      'GET /users/bob': { status: 200, body: bob },
      'GET /users/alice': { status: 200, body: { ...bob, id: 1, username: 'alice', name: 'Alice Doe' } },
      'GET /users/alice/tweets': emptyTimeline,
    }
  }
  function NavType() {
    return <output data-testid="nav-type">{useNavigationType()}</output>
  }
  function renderWith(entries: Parameters<typeof MemoryRouter>[0]['initialEntries']) {
    return render(
      <MemoryRouter initialEntries={entries}>
        <NavType />
        <App />
      </MemoryRouter>,
    )
  }
  async function logIn() {
    await userEvent.type(await screen.findByLabelText('Email or username'), 'alice')
    await userEvent.type(screen.getByLabelText('Password'), 'password1')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
  }
  const onFeed = async () => {
    expect(await screen.findByLabelText('Tweet text')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
  }

  it('lands on the feed from /login and REPLACES the history entry (Back does not return to the form)', async () => {
    mockApi(handlers())
    renderWith(['/login'])
    await logIn()
    await onFeed()
    expect(screen.getByTestId('nav-type')).toHaveTextContent('REPLACE')
    expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull()
  })

  it('opening a protected deep link while logged out goes to /login first, then lands on the feed (not on that page)', async () => {
    mockApi(handlers())
    renderApp('/u/bob')
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    await logIn()
    await onFeed()
    expect(screen.queryByRole('heading', { name: 'Bob Builder' })).toBeNull()
  })

  it('lands on the feed after logging out from a profile and logging in again', async () => {
    mockApi(handlers())
    renderApp('/login')
    await logIn()
    await onFeed()
    // open the own profile, log out there, log in again
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))
    expect(await screen.findByRole('heading', { name: 'Alice Doe' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    await userEvent.click(within(await logoutDialog()).getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    await logIn()
    await onFeed()
  })

  it('ignores a stale "from" in the location state (the old redirect-back mechanism is gone)', async () => {
    mockApi(handlers())
    renderWith([{ pathname: '/login', state: { from: '/u/bob' } }])
    await logIn()
    await onFeed()
  })

  it('a logged-in visit to /login or /register goes to the feed even with a "from" state', async () => {
    mockApi({ ...handlers(), 'GET /auth/me': { status: 200, body: alice } })
    renderWith([{ pathname: '/register', state: { from: '/u/bob' } }])
    await onFeed()
  })
})

describe('register', () => {
  async function fill(values: Partial<Record<string, string>> = {}) {
    const v = { Email: 'new@example.com', Username: 'newuser', Name: 'New User', Password: 'password1', ...values }
    for (const [label, value] of Object.entries(v)) {
      const el = await screen.findByLabelText(label)
      await userEvent.clear(el)
      if (value) await userEvent.type(el, value)
    }
  }

  it('sends the exact body and goes to login with a notice', async () => {
    const api = mockApi({
      'GET /auth/me': unauth,
      'POST /auth/register': { status: 201, body: { ...alice, username: 'newuser' } },
    })
    renderApp('/register')
    await fill()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Account created')
    expect(api.of('POST', '/auth/register')[0].body).toEqual({
      email: 'new@example.com',
      username: 'newuser',
      name: 'New User',
      password: 'password1',
    })
  })

  it.each([
    ['Username', 'ab', 'Username must be 3-20 characters'],
    ['Username', 'bad-name', 'letters, numbers and underscores'],
    ['Name', '', 'Name is required'],
    ['Password', '1234567', 'Password must be 8-128 characters'],
    ['Email', 'nope', 'valid email'],
  ])('blocks submit with invalid %s=%s', async (label, value, message) => {
    const api = mockApi({ 'GET /auth/me': unauth })
    renderApp('/register')
    await fill({ [label]: value })
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument()
    expect(api.of('POST', '/auth/register')).toHaveLength(0)
  })

  it('accepts the boundary values', async () => {
    const api = mockApi({
      'GET /auth/me': unauth,
      'POST /auth/register': { status: 201, body: alice },
    })
    renderApp('/register')
    await fill({ Username: 'a'.repeat(20), Name: 'n'.repeat(50), Password: 'p'.repeat(128) })
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByRole('heading', { name: 'Log in' })
    expect(api.of('POST', '/auth/register')).toHaveLength(1)
  })

  it.each(['Email already registered', 'Username already taken'])('shows server 409 "%s"', async (message) => {
    mockApi({ 'GET /auth/me': unauth, 'POST /auth/register': { status: 409, body: { message } } })
    renderApp('/register')
    await fill()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })

  it('shows server 400 messages given as an array', async () => {
    mockApi({
      'GET /auth/me': unauth,
      'POST /auth/register': { status: 400, body: { message: ['email must be an email', 'name too long'] } },
    })
    renderApp('/register')
    await fill()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('email must be an email')
    expect(alert).toHaveTextContent('name too long')
  })
})
