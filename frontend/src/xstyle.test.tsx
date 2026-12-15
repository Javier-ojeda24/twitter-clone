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

describe('decorative X-style entries (S22/L65)', () => {
  const rail = ['Explore', 'Notifications', 'Chat', 'Calls', 'Grok', 'History', 'Creator Studio', 'Articles', 'Premium', 'More']
  const tabs = ['For you', 'Following', 'News', 'Sports', 'Politics']
  const cards = ['Subscribe to Premium', "Today's News", "What's happening", 'Who to follow']

  async function renderHome() {
    stubDesktop()
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': { status: 200, body: { items: [], nextCursor: null } } })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    return api
  }

  it('are disabled plain elements: not links, buttons, headings of other levels or list items', async () => {
    await renderHome()
    for (const text of [...rail, ...tabs, 'Follow']) {
      const els = screen.getAllByText(text)
      expect(els.length).toBeGreaterThan(0)
      for (const el of els) {
        expect(el.closest('[aria-disabled="true"]')).not.toBeNull()
        expect(el.closest('a, button, li, [role="status"]')).toBeNull()
      }
    }
    for (const title of cards) {
      const h = screen.getByRole('heading', { level: 2, name: title })
      expect(h.closest('[aria-disabled="true"]')).not.toBeNull()
    }
    expect(screen.queryByRole('button', { name: /follow/i })).toBeNull()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('do nothing when clicked: no navigation and no API call', async () => {
    const api = await renderHome()
    const before = api.calls.length
    await userEvent.click(screen.getByText('News'))
    await userEvent.click(screen.getByText('Notifications'))
    await userEvent.click(screen.getByText('Subscribe'))
    expect(api.calls.length).toBe(before)
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
  })

  it('leave the real navigation intact (one link each) and show the X logo', async () => {
    await renderHome()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const name of ['Home', 'Search', 'Profile']) expect(within(nav).getAllByRole('link', { name })).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: 'Post' })).toHaveLength(1)
    const logo = screen.getByRole('link', { name: 'Twitter Clone' })
    expect(logo.querySelector('svg path')?.getAttribute('d')).toMatch(/^M18\.244 2\.25/)
  })
})
