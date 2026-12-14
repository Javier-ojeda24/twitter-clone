import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeToggle } from './components/ThemeToggle'
import { ThemeProvider } from './theme/ThemeProvider'

type Listener = (e: { matches: boolean }) => void

/** Controllable matchMedia: `setDark` flips the system preference and notifies listeners. */
function stubMatchMedia(initialDark: boolean) {
  let dark = initialDark
  const listeners = new Set<Listener>()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return query.includes('dark') ? dark : !dark
      },
      media: query,
      addEventListener: (_: string, l: Listener) => listeners.add(l),
      removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    })),
  )
  return {
    setDark(next: boolean) {
      dark = next
      act(() => listeners.forEach((l) => l({ matches: next })))
    },
  }
}

const root = document.documentElement
const renderToggle = () =>
  render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  )
const toggle = () => screen.getByRole('button', { name: /^Theme:/ })

beforeEach(() => {
  localStorage.clear()
  root.removeAttribute('data-theme')
  root.removeAttribute('data-theme-mode')
  root.style.colorScheme = ''
})
afterEach(() => vi.restoreAllMocks())

describe('theme', () => {
  it.each([
    [true, 'dark'],
    [false, 'light'],
  ])('defaults to the system preference (dark=%s -> %s)', (dark, expected) => {
    stubMatchMedia(dark)
    renderToggle()
    expect(root.dataset.theme).toBe(expected)
    expect(root.style.colorScheme).toBe(expected)
    expect(toggle()).toHaveAccessibleName('Theme: System. Switch to Light.')
  })

  it('cycles System -> Light -> Dark -> System, updating name, root attribute and storage', async () => {
    stubMatchMedia(true)
    renderToggle()
    await userEvent.click(toggle())
    expect(toggle()).toHaveAccessibleName('Theme: Light. Switch to Dark.')
    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
    expect(localStorage.getItem('theme')).toBe('light')

    await userEvent.click(toggle())
    expect(toggle()).toHaveAccessibleName('Theme: Dark. Switch to System.')
    expect(root.dataset.theme).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')

    await userEvent.click(toggle())
    expect(toggle()).toHaveAccessibleName('Theme: System. Switch to Light.')
    expect(localStorage.getItem('theme')).toBeNull() // System is "no explicit choice"
    expect(root.dataset.theme).toBe('dark') // the system is dark
  })

  it('is keyboard operable', async () => {
    stubMatchMedia(false)
    renderToggle()
    await userEvent.tab()
    expect(toggle()).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(root.dataset.theme).toBe('light')
    await userEvent.keyboard(' ')
    expect(root.dataset.theme).toBe('dark')
  })

  it('restores an explicit stored choice over the system preference', () => {
    stubMatchMedia(false)
    localStorage.setItem('theme', 'dark')
    renderToggle()
    expect(root.dataset.theme).toBe('dark')
    expect(toggle()).toHaveAccessibleName('Theme: Dark. Switch to System.')
  })

  it('ignores an invalid stored value', () => {
    stubMatchMedia(true)
    localStorage.setItem('theme', 'purple')
    renderToggle()
    expect(root.dataset.theme).toBe('dark')
    expect(toggle()).toHaveAccessibleName('Theme: System. Switch to Light.')
  })

  it('follows live system changes while on System, but not after an explicit choice', async () => {
    const media = stubMatchMedia(false)
    renderToggle()
    expect(root.dataset.theme).toBe('light')
    media.setDark(true)
    expect(root.dataset.theme).toBe('dark')
    media.setDark(false)
    expect(root.dataset.theme).toBe('light')

    await userEvent.click(toggle()) // explicit Light
    media.setDark(true)
    expect(root.dataset.theme).toBe('light')
  })

  it('does not crash when localStorage throws, and still switches theme', async () => {
    stubMatchMedia(false)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    renderToggle()
    expect(root.dataset.theme).toBe('light')
    await userEvent.click(toggle())
    await userEvent.click(toggle())
    expect(root.dataset.theme).toBe('dark')
  })

  it('works when matchMedia does not exist (falls back to light)', () => {
    vi.stubGlobal('matchMedia', undefined)
    renderToggle()
    expect(root.dataset.theme).toBe('light')
  })
})
