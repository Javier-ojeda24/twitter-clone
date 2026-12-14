import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, mockApi } from './test/api'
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

describe('logout', () => {
  it('POSTs /auth/logout and returns to login', async () => {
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
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(api.of('POST', '/auth/logout')).toHaveLength(1)
    await waitFor(() => expect(api.of('POST', '/auth/logout')[0].init.credentials).toBe('same-origin'))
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
