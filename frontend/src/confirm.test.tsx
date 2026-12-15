import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alice, emptyTimeline, mockApi, type Handler } from './test/api'
import { findDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

// S27 confirmation dialogs: delete tweet, remove photo, log out.
const me = { status: 200, body: alice }
const mine = { id: 7, content: 'my own', createdAt: '2025-02-01T12:00:00.000Z', author: { id: 1, username: 'alice', name: 'Alice Doe', avatarUrl: null }, imageUrl: null, likesCount: 0, likedByMe: false }
const timeline = { status: 200, body: { items: [mine], nextCursor: null } }
const profile = (avatarUrl: string | null) => ({
  status: 200,
  body: { id: 1, username: 'alice', name: 'Alice Doe', bio: null, createdAt: alice.createdAt, avatarUrl, followersCount: 0, followingCount: 0 },
})
const url = '/media/' + 'a'.repeat(32) + '.png'

const DELETE_TEXT = "This can't be undone and it will be removed from your profile and the timelines of your followers."

async function openDelete() {
  const trigger = await screen.findByRole('button', { name: 'Delete tweet' })
  await userEvent.click(trigger)
  return { trigger, dialog: await findDialog('Delete tweet?') }
}

describe('confirmation dialog: contract (delete tweet)', () => {
  let api: ReturnType<typeof mockApi>
  beforeEach(() => {
    api = mockApi({ 'GET /auth/me': me, 'GET /timeline': timeline, 'DELETE /tweets/7': { status: 204 } })
  })

  it('opens an alertdialog with title, text and the exact buttons; no request is sent yet', async () => {
    renderApp('/')
    const { dialog } = await openDelete()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleName('Delete tweet?')
    expect(dialog).toHaveAccessibleDescription(DELETE_TEXT)
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(0)
    expect(screen.getByText('my own')).toBeInTheDocument()
  })

  it('is rendered in a portal on <body>, hides the rest of the page and locks the body scroll while open', async () => {
    renderApp('/')
    const { dialog } = await openDelete()
    expect(dialog.parentElement?.parentElement?.parentElement).toBe(document.body)
    expect(document.body.style.overflow).toBe('hidden')
    expect(Array.from(document.body.children).some((el) => el.getAttribute('aria-hidden') === 'true' && el.hasAttribute('inert'))).toBe(true)
    expect(screen.queryByRole('button', { name: 'Delete tweet' })).toBeNull() // the trigger is outside the modal
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(document.body.style.overflow).toBe('')
    expect(Array.from(document.body.children).filter((el) => el.hasAttribute('aria-hidden') || el.hasAttribute('inert'))).toHaveLength(0)
  })

  it('focuses Cancel (the safe action) first', async () => {
    renderApp('/')
    const { dialog } = await openDelete()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('Cancel closes it, sends no request and returns focus to the trigger', async () => {
    renderApp('/')
    const { trigger, dialog } = await openDelete()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(0)
    expect(screen.getByText('my own')).toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('Escape closes it, sends no request and returns focus to the trigger', async () => {
    renderApp('/')
    const { trigger } = await openDelete()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(0)
    expect(trigger).toHaveFocus()
  })

  it('a click on the backdrop cancels; a click inside the dialog does not', async () => {
    renderApp('/')
    const { dialog } = await openDelete()
    await userEvent.click(within(dialog).getByRole('heading', { name: 'Delete tweet?' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await userEvent.click(dialog.parentElement!)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(0)
  })

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    renderApp('/')
    const { dialog } = await openDelete()
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
    const del = within(dialog).getByRole('button', { name: 'Delete' })
    expect(cancel).toHaveFocus()
    await userEvent.tab()
    expect(del).toHaveFocus()
    await userEvent.tab()
    expect(cancel).toHaveFocus() // wraps forward
    await userEvent.tab({ shift: true })
    expect(del).toHaveFocus() // wraps backward
    await userEvent.tab({ shift: true })
    expect(cancel).toHaveFocus()
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  it('Confirm runs the action exactly once (also on a double click), shows progress and disables the button meanwhile', async () => {
    let release: () => void = () => {}
    api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': timeline,
      'DELETE /tweets/7': () => new Promise((r) => (release = () => r({ status: 204 }))),
    })
    renderApp('/')
    const { dialog } = await openDelete()
    await userEvent.dblClick(within(dialog).getByRole('button', { name: 'Delete' }))
    const busy = await within(dialog).findByRole('button', { name: 'Deleting…' })
    expect(busy).toBeDisabled()
    expect(dialog).toHaveAttribute('aria-busy', 'true')
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(1)
    await userEvent.keyboard('{Escape}') // an in-flight request cannot be cancelled
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(dialog.contains(document.activeElement)).toBe(true)
    release()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByText('my own')).toBeNull()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(1)
  })

  it('an error keeps the dialog open with the message and the tweet in place; Retry works', async () => {
    let fail = true
    api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': timeline,
      'DELETE /tweets/7': () => (fail ? { status: 500, body: { message: 'Server exploded' } } : { status: 204 }),
    })
    renderApp('/')
    const { dialog } = await openDelete()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.getByRole('alertdialog', { name: 'Delete tweet?' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.body).toHaveTextContent('my own')

    fail = false
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByText('my own')).toBeNull()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(2)
  })
})

describe('confirmation dialog: delete from the profile list', () => {
  it('Cancel sends nothing; Confirm deletes', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /users/alice': profile(null),
      'GET /users/alice/tweets': timeline,
      'DELETE /tweets/7': { status: 204 },
    })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Delete tweet' }))
    await userEvent.click(within(await findDialog('Delete tweet?')).getByRole('button', { name: 'Cancel' }))
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Delete tweet' }))
    await userEvent.click(within(await findDialog('Delete tweet?')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No tweets yet')).toBeInTheDocument()
    expect(api.of('DELETE', '/tweets/7')).toHaveLength(1)
  })
})

describe('confirmation dialog: remove photo', () => {
  const routes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({
    'GET /auth/me': { status: 200, body: { ...alice, avatarUrl: url } },
    'GET /timeline': emptyTimeline,
    'GET /users/alice/tweets': emptyTimeline,
    'GET /users/alice': profile(url),
    'DELETE /users/me/avatar': { status: 200, body: { ...alice, avatarUrl: null } },
    ...extra,
  })

  it('opens with the exact copy; Cancel and Escape send nothing and return focus to the button', async () => {
    const api = mockApi(routes())
    renderApp('/u/alice')
    const trigger = await screen.findByRole('button', { name: 'Remove photo' })
    await userEvent.click(trigger)
    const dialog = await findDialog('Remove photo?')
    expect(dialog).toHaveAccessibleDescription('Your profile will go back to showing your initials.')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(trigger).toHaveFocus()
    await userEvent.click(trigger)
    await findDialog('Remove photo?')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(api.of('DELETE', '/users/me/avatar')).toHaveLength(0)
  })

  it('an error keeps the dialog open with the message and the photo; Retry succeeds', async () => {
    let fail = true
    const api = mockApi(
      routes({
        'DELETE /users/me/avatar': () => (fail ? { status: 500, body: { message: 'Could not remove' } } : { status: 200, body: { ...alice, avatarUrl: null } }),
      }),
    )
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
    const dialog = await findDialog('Remove photo?')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not remove')
    fail = false
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Remove photo' })).toBeNull()
    expect(api.of('DELETE', '/users/me/avatar')).toHaveLength(2)
  })
})

describe('confirmation dialog: log out', () => {
  function stubDesktop() {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} })),
    )
  }

  it('mobile bar: opens with the exact copy; Cancel/Escape send no request and restore focus; Confirm clears the session', async () => {
    let logged = true
    const api = mockApi({
      'GET /auth/me': () => (logged ? me : { status: 401, body: { message: 'Unauthorized' } }),
      'GET /timeline': emptyTimeline,
      'POST /auth/logout': () => {
        logged = false
        return { status: 204 }
      },
    })
    renderApp('/')
    const trigger = await screen.findByRole('button', { name: 'Log out' })
    await userEvent.click(trigger)
    const dialog = await findDialog('Log out?')
    expect(dialog).toHaveAccessibleDescription('You can log back in at any time.')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
    await userEvent.click(trigger)
    await userEvent.click(within(await findDialog('Log out?')).getByRole('button', { name: 'Cancel' }))
    expect(trigger).toHaveFocus()
    expect(api.of('POST', '/auth/logout')).toHaveLength(0)
    expect(screen.getByLabelText('Tweet text')).toBeInTheDocument()

    await userEvent.click(trigger)
    await userEvent.click(within(await findDialog('Log out?')).getByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(api.of('POST', '/auth/logout')).toHaveLength(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('desktop account menu: Log out opens the dialog; Cancel returns focus to the menu trigger and sends nothing', async () => {
    stubDesktop()
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline, 'POST /auth/logout': { status: 204 } })
    renderApp('/')
    const trigger = await screen.findByRole('button', { name: /^Account menu/ })
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }))
    const dialog = await findDialog('Log out?')
    expect(screen.queryByRole('menu')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(trigger).toHaveFocus()
    expect(api.of('POST', '/auth/logout')).toHaveLength(0)
  })
})
