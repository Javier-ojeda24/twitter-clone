import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { alice, mockApi } from './test/api'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }
const carol = { id: 3, username: 'carol', name: 'Carol Poe', bio: null }

function stubDesktop() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} })),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('right column (>= 1000px)', () => {
  it('has a search box that opens /search?q=... and runs that search; blank input does nothing', async () => {
    stubDesktop()
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': { status: 200, body: { items: [], nextCursor: null } }, 'GET /search/users': { status: 200, body: { items: [carol] } } })
    renderApp('/')
    const box = await screen.findByRole('searchbox', { name: 'Search' })
    expect(screen.getByRole('heading', { level: 2, name: 'About' })).toBeInTheDocument()
    await userEvent.type(box, '   {Enter}')
    expect(screen.queryByRole('heading', { level: 1, name: 'Search' })).toBeNull()
    await userEvent.type(box, 'car{Enter}')
    expect(await screen.findByRole('heading', { level: 1, name: 'Search' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search users' })).toHaveValue('car')
    await waitFor(() => expect(api.calls.some((c) => c.path === '/search/users?q=car')).toBe(true))
    expect(await within(screen.getByRole('list', { name: 'Search results' })).findByText('Carol Poe')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Search' })).toBeNull() // no duplicate box on the Search page
  })

  it('is not rendered below 1000px', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    expect(screen.queryByRole('heading', { name: 'About' })).toBeNull()
  })
})

describe('search page q param', () => {
  it('starts with the q value and searches it', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /search/users': { status: 200, body: { items: [carol] } } })
    renderApp('/search?q=car%20l')
    expect(await screen.findByRole('searchbox', { name: 'Search users' })).toHaveValue('car l')
    await waitFor(() => expect(api.calls.some((c) => c.path === '/search/users?q=car%20l')).toBe(true), { timeout: 2000 })
  })
})

describe('Post FAB (< 640px)', () => {
  it('focuses the composer, also from a profile page', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: { ...alice, followersCount: 1, followingCount: 2 } } })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('link', { name: 'Post' }))
    expect(await screen.findByLabelText('Tweet text')).toHaveFocus()
  })
})
