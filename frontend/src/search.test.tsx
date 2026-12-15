import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { alice, mockApi } from './test/api'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const carol = { id: 3, username: 'carol', name: 'Carol Poe', bio: 'I like <b>cats</b>' }
const searchCalls = (api: ReturnType<typeof mockApi>) => api.calls.filter((c) => c.path.startsWith('/search'))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('search page', () => {
  it('is reachable from the main navigation at /search', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': { status: 200, body: { items: [], nextCursor: null } } })
    renderApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const link = within(nav).getByRole('link', { name: 'Search' })
    expect(link).toHaveAttribute('href', '/search')
    await userEvent.click(link)
    expect(await screen.findByRole('heading', { level: 1, name: 'Search' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search users' })).toBeInTheDocument()
  })

  it('never calls the API for a blank query (empty or whitespace)', async () => {
    const api = mockApi({ 'GET /auth/me': me })
    renderApp('/search')
    const box = await screen.findByRole('searchbox', { name: 'Search users' })
    await userEvent.type(box, '   ')
    await wait(450)
    expect(searchCalls(api)).toHaveLength(0)
    expect(screen.queryByText('No users found.')).toBeNull()
  })

  it('debounces: one request for a burst of keystrokes, none before the delay, with the trimmed query', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 200, body: { items: [carol] } } })
    renderApp('/search')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search users' }), '  car ')
    expect(searchCalls(api)).toHaveLength(0)
    await waitFor(() => expect(searchCalls(api)).toHaveLength(1), { timeout: 2000 })
    expect(searchCalls(api)[0].path).toBe('/search/users?q=car')
    await wait(450)
    expect(searchCalls(api)).toHaveLength(1)
  })

  it('lists username, name and bio (as text) with a link to /u/:username', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 200, body: { items: [carol] } } })
    renderApp('/search')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search users' }), 'car')
    const list = await screen.findByRole('list', { name: 'Search results' })
    const item = within(list).getByRole('listitem')
    expect(within(item).getByRole('link', { name: /Carol Poe/ })).toHaveAttribute('href', '/u/carol')
    expect(within(item).getByText('@carol')).toBeInTheDocument()
    expect(within(item).getByText('I like <b>cats</b>')).toBeInTheDocument()
    expect(item.querySelector('b')).toBeNull()
  })

  it('shows "No users found." when nothing matches', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 200, body: { items: [] } } })
    renderApp('/search')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search users' }), 'zzz')
    expect(await screen.findByText('No users found.')).toBeInTheDocument()
  })

  it('shows the error when the search fails', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 500, body: { message: 'search broke' } } })
    renderApp('/search')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search users' }), 'abc')
    expect(await screen.findByRole('alert')).toHaveTextContent('search broke')
  })

  it('clearing the input removes the results and does not call the API again', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 200, body: { items: [carol] } } })
    renderApp('/search')
    const box = await screen.findByRole('searchbox', { name: 'Search users' })
    await userEvent.type(box, 'car')
    await screen.findByRole('list', { name: 'Search results' })
    await userEvent.clear(box)
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Search results' })).toBeNull())
    await wait(450)
    expect(searchCalls(api)).toHaveLength(1)
  })

  it('limits the input to 50 characters', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/search')
    expect(await screen.findByRole('searchbox', { name: 'Search users' })).toHaveAttribute('maxlength', '50')
  })
})
