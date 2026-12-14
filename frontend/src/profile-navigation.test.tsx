import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { alice, mockApi } from './test/api'
import { renderApp } from './test/renderApp'

// Every render of the avatar and of the "Edit profile" button is logged in order, so the test can
// look at each committed frame instead of only the final DOM.
const frames: string[] = []
vi.mock('./components/Avatar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/Avatar')>()
  return {
    ...actual,
    Avatar: (props: Parameters<typeof actual.Avatar>[0]) => {
      frames.push(`profile:${props.username}`)
      return actual.Avatar(props)
    },
  }
})
vi.mock('./components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/ui')>()
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      if (props.children === 'Edit profile') frames.push('edit-button')
      return actual.Button(props)
    },
  }
})

const bob = { id: 2, username: 'bob', name: 'Bob Builder', bio: null, createdAt: '2024-06-01T00:00:00.000Z', followersCount: 0, followingCount: 0 }

describe('profile navigation', () => {
  it('never renders an edit button next to another user profile after navigating bob -> own profile', async () => {
    mockApi({
      'GET /auth/me': { status: 200, body: alice },
      'GET /users/bob': { status: 200, body: bob },
      'GET /users/alice': { status: 200, body: { ...alice, email: undefined, followersCount: 0, followingCount: 0 } },
      'GET /users/alice/following': { status: 200, body: { items: [], nextCursor: null } },
    })
    renderApp('/u/bob')
    await screen.findByRole('heading', { name: 'Bob Builder' })
    frames.length = 0

    await userEvent.click(screen.getByRole('link', { name: 'Profile' }))
    expect(await screen.findByRole('button', { name: 'Edit profile' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Alice Doe' })).toBeInTheDocument()

    // each edit-button frame is preceded by the avatar of the viewer's own profile
    let last = ''
    for (const f of frames) {
      if (f.startsWith('profile:')) last = f
      else expect(last).toBe('profile:alice')
    }
    expect(frames).toContain('edit-button')
  })
})
