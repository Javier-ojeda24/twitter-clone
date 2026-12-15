import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { alice, mockApi } from './test/api'
import { confirmDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: alice }

/** Desktop viewport: min-width queries match. */
function stubDesktop() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  )
}

describe('app shell, desktop rail (>= 640)', () => {
  beforeEach(() => {
    stubDesktop()
    mockApi({ 'GET /auth/me': me, 'POST /auth/logout': { status: 204 } })
  })

  it('has a left rail with Home, Profile, a Post link and the account menu, and no bottom tab bar', async () => {
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav.className).not.toMatch(/fixed/)
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/u/alice')
    expect(within(nav).queryByRole('button')).toBeNull()
    expect(screen.getByRole('link', { name: 'Post' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Twitter Clone' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
  })

  it('opens the account menu with theme toggle and Log out; Escape closes it and returns focus', async () => {
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    const trigger = screen.getByRole('button', { name: 'Account menu: Alice Doe @alice' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).toBeNull()
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('menu', { name: 'Account' })
    expect(within(menu).getByRole('menuitem', { name: /^Theme:/ })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /^Theme:/ })).toHaveFocus() // first item takes focus
    expect(within(menu).getByRole('menuitem', { name: 'Log out' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('returns focus to the menu trigger after activating the Theme item', async () => {
    renderApp('/')
    const trigger = await screen.findByRole('button', { name: /^Account menu/ })
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('menuitem', { name: /^Theme:/ }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('switches the shell with rem media queries that match the Tailwind sm breakpoint', async () => {
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    const queries = vi.mocked(window.matchMedia).mock.calls.map((c) => c[0])
    expect(queries).toContain('(min-width: 40rem)')
    expect(queries.some((q) => q.includes('px'))).toBe(false)
  })

  it('logs out from the account menu', async () => {
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }))
    await confirmDialog('Log out?', 'Log out')
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
  })

  it('the Post link focuses the composer, also from a profile page', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: { ...alice, followersCount: 0, followingCount: 0 } } })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('link', { name: 'Post' }))
    expect(await screen.findByLabelText('Tweet text')).toHaveFocus()
  })
})

describe('app shell, mobile (< 640)', () => {
  it('has a bottom tab bar with Home, Profile, theme toggle and Log out, and no rail', async () => {
    mockApi({ 'GET /auth/me': me })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('button', { name: 'Log out' })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: /^Theme:/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Account menu/ })).toBeNull()
  })
})

describe('page header', () => {
  let historyLength: MockInstance | undefined
  // Restored here, not at the end of the test body, so a failing assertion cannot leak the spy into later tests.
  afterEach(() => {
    historyLength?.mockRestore()
    historyLength = undefined
  })

  it('Back goes to Home, not out of the app, when the profile was opened directly', async () => {
    historyLength = vi.spyOn(window.history, 'length', 'get').mockReturnValue(5)
    mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: { ...alice, followersCount: 1, followingCount: 2 } } })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(await screen.findByLabelText('Tweet text')).toBeInTheDocument()
  })

  it('Back returns to the previous page inside the app', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: { ...alice, followersCount: 1, followingCount: 2 } } })
    renderApp('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Profile' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(await screen.findByLabelText('Tweet text')).toBeInTheDocument()
  })

  it('shows the profile name and a Back button on profile pages', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /users/alice': { status: 200, body: { ...alice, followersCount: 1, followingCount: 2 } } })
    renderApp('/u/alice')
    expect(await screen.findByRole('heading', { name: 'Alice Doe' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
  })
})
