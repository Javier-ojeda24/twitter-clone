import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alice, emptyTimeline, mockApi } from './test/api'
import { confirmDialog } from './test/dialog'
import { renderApp } from './test/renderApp'

const me = { status: 200, body: { ...alice, avatarUrl: null } }
const png = (name = 'pic.png') => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' })
const author = { id: 1, username: 'alice', name: 'Alice Doe', avatarUrl: null }
const tweet = (over: object = {}) => ({
  id: 1,
  content: 'hi',
  createdAt: '2025-02-01T12:00:00.000Z',
  author,
  likesCount: 0,
  likedByMe: false,
  imageUrl: null,
  ...over,
})
const media = (c: string, ext = 'png') => `/media/${c.repeat(32)}.${ext}`
const timelineOf = (...items: object[]) => ({ status: 200, body: { items, nextCursor: null } })
const imgIn = (root: ParentNode, src: string) => root.querySelector(`img[src="${src}"]`)

let urlCount = 0
const revoke = vi.fn()
beforeEach(() => {
  urlCount = 0
  revoke.mockClear()
  URL.createObjectURL = vi.fn(() => `blob:mock-${++urlCount}`)
  URL.revokeObjectURL = revoke
})

/** Desktop viewport: min-width queries match (the rail with the account menu exists). */
function stubDesktop() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} })),
  )
}

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement

describe('compose image', () => {
  it('has an accessible Add image control and a restricted hidden file input', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    expect(screen.getByRole('button', { name: 'Add image' })).toBeEnabled()
    expect(fileInput()).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp')
    expect(fileInput()).toHaveClass('sr-only')
  })

  it('previews the chosen image, removes it and revokes the object URL', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png())
    expect(screen.getByAltText('Selected image preview')).toHaveAttribute('src', 'blob:mock-1')
    await userEvent.click(screen.getByRole('button', { name: 'Remove image' }))
    expect(screen.queryByAltText('Selected image preview')).not.toBeInTheDocument()
    expect(revoke).toHaveBeenCalledWith('blob:mock-1')
  })

  it('revokes the object URL on unmount', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    const { unmount } = renderApp('/')
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png())
    unmount()
    expect(revoke).toHaveBeenCalledWith('blob:mock-1')
  })

  it('rejects an unsupported type with the shared wording and no preview', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'a.gif', { type: 'image/gif' })] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported image type')
    expect(screen.queryByAltText('Selected image preview')).not.toBeInTheDocument()
  })

  it('rejects files over 5 MB but accepts exactly 5 MB', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })
    fireEvent.change(fileInput(), { target: { files: [big] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Image too large')
    expect(screen.queryByAltText('Selected image preview')).not.toBeInTheDocument()
    const exact = new File([new Uint8Array(5 * 1024 * 1024)], 'ok.webp', { type: 'image/webp' })
    fireEvent.change(fileInput(), { target: { files: [exact] } })
    expect(await screen.findByAltText('Selected image preview')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('still requires text: an image alone does not enable Post', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    renderApp('/')
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png())
    expect(screen.getByRole('button', { name: 'Post' })).toBeDisabled()
  })

  it('posts multipart with content+image (no manual Content-Type), then clears the image', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'POST /tweets': { status: 201, body: tweet({ content: 'with pic', imageUrl: media('a') }) },
    })
    renderApp('/')
    await userEvent.type(await screen.findByLabelText('Tweet text'), 'with pic')
    await userEvent.upload(fileInput(), png())
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    const list = await screen.findByRole('list', { name: 'Timeline' })
    const img = await within(list).findByRole('img', { name: "Image attached to Alice Doe's tweet" })
    expect(img).toHaveAttribute('src', media('a'))
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('decoding', 'async')
    const [call] = api.of('POST', '/tweets')
    expect(call!.init.body).toBeInstanceOf(FormData)
    const fd = call!.init.body as FormData
    expect(fd.get('content')).toBe('with pic')
    expect((fd.get('image') as File).name).toBe('pic.png')
    expect(call!.init.headers).toBeUndefined()
    expect(screen.queryByAltText('Selected image preview')).not.toBeInTheDocument()
    expect(revoke).toHaveBeenCalled()
  })

  it('keeps sending JSON without an image', async () => {
    const api = mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline, 'POST /tweets': { status: 201, body: tweet({ content: 'plain' }) } })
    renderApp('/')
    await userEvent.type(await screen.findByLabelText('Tweet text'), 'plain')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    await screen.findByText('plain', { selector: 'p' })
    expect(api.of('POST', '/tweets')[0]!.body).toEqual({ content: 'plain' })
  })

  it('keeps the image and shows the server error after a failed post (415)', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline, 'POST /tweets': { status: 415, body: { message: 'Unsupported image type' } } })
    renderApp('/')
    await userEvent.type(await screen.findByLabelText('Tweet text'), 'hello')
    await userEvent.upload(fileInput(), png())
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported image type')
    expect(screen.getByAltText('Selected image preview')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled()
  })
})

describe('tweet image and avatars', () => {
  it('hides a broken tweet image without breaking the card', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': timelineOf(tweet({ imageUrl: media('b', 'jpg') })) })
    renderApp('/')
    const img = await screen.findByRole('img', { name: "Image attached to Alice Doe's tweet" })
    fireEvent.error(img)
    expect(screen.queryByRole('img', { name: "Image attached to Alice Doe's tweet" })).not.toBeInTheDocument()
    expect(screen.getByText('hi', { selector: 'p' })).toBeInTheDocument()
  })

  it('renders no image element when imageUrl is null', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': timelineOf(tweet()) })
    renderApp('/')
    await screen.findByText('hi', { selector: 'p' })
    expect(screen.queryByRole('img', { name: /Image attached/ })).not.toBeInTheDocument()
  })

  it('shows the author avatar image and falls back to initials on error', async () => {
    const url = media('c')
    mockApi({ 'GET /auth/me': me, 'GET /timeline': timelineOf(tweet({ author: { ...author, avatarUrl: url } })) })
    renderApp('/')
    const li = within(await screen.findByRole('list', { name: 'Timeline' })).getAllByRole('listitem')[0]!
    const img = imgIn(li, url) as HTMLImageElement
    expect(img).toBeTruthy()
    expect(img).toHaveAttribute('alt', '')
    fireEvent.error(img)
    expect(imgIn(li, url)).toBeNull()
    expect(within(li).getByText('AD')).toBeInTheDocument()
  })

  it('shows the avatar in the account menu button', async () => {
    stubDesktop()
    const url = media('d', 'webp')
    mockApi({ 'GET /auth/me': { status: 200, body: { ...alice, avatarUrl: url } }, 'GET /timeline': emptyTimeline })
    renderApp('/')
    const menu = await screen.findByRole('button', { name: /^Account menu/ })
    expect(imgIn(menu, url)).toBeTruthy()
  })

  it('shows avatars in search results', async () => {
    const url = media('e')
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'GET /search/users': { status: 200, body: { items: [{ id: 2, username: 'bob', name: 'Bob', bio: null, avatarUrl: url }] } },
    })
    renderApp('/search')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search users' }), 'bob')
    const list = await screen.findByRole('list', { name: 'Search results' })
    expect(imgIn(list, url)).toBeTruthy()
  })
})

describe('own profile photo', () => {
  const url = media('f')
  const profile = (avatarUrl: string | null) => ({
    status: 200,
    body: { id: 1, username: 'alice', name: 'Alice Doe', bio: null, createdAt: alice.createdAt, avatarUrl, followersCount: 0, followingCount: 0 },
  })

  it('uploads a new photo, shows it and refreshes the auth user (account menu)', async () => {
    stubDesktop()
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'GET /users/alice/tweets': emptyTimeline,
      'GET /users/alice': profile(null),
      'PUT /users/me/avatar': { status: 200, body: { ...alice, avatarUrl: url } },
    })
    renderApp('/u/alice')
    await screen.findByRole('button', { name: 'Change photo' })
    expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument()
    await userEvent.upload(fileInput(), png('me.png'))
    await screen.findByRole('button', { name: 'Remove photo' })
    const [call] = api.of('PUT', '/users/me/avatar')
    expect(call!.init.body).toBeInstanceOf(FormData)
    expect(((call!.init.body as FormData).get('avatar') as File).name).toBe('me.png')
    expect(call!.init.headers).toBeUndefined()
    expect(imgIn(screen.getByRole('article'), url)).toBeTruthy()
    expect(imgIn(screen.getByRole('button', { name: /^Account menu/ }), url)).toBeTruthy()
  })

  it('removes the photo (DELETE) and goes back to initials', async () => {
    stubDesktop()
    const api = mockApi({
      'GET /auth/me': { status: 200, body: { ...alice, avatarUrl: url } },
      'GET /timeline': emptyTimeline,
      'GET /users/alice/tweets': emptyTimeline,
      'GET /users/alice': profile(url),
      'DELETE /users/me/avatar': { status: 200, body: { ...alice, avatarUrl: null } },
    })
    renderApp('/u/alice')
    await userEvent.click(await screen.findByRole('button', { name: 'Remove photo' }))
    expect(api.of('DELETE', '/users/me/avatar')).toHaveLength(0)
    await confirmDialog('Remove photo?', 'Remove')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument())
    expect(api.of('DELETE', '/users/me/avatar')).toHaveLength(1)
    expect(imgIn(screen.getByRole('article'), url)).toBeNull()
    expect(screen.getByRole('button', { name: /^Account menu/ }).querySelector('img')).toBeNull()
  })

  it('validates client side and shows server errors, keeping the old avatar', async () => {
    const api = mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'GET /users/alice/tweets': emptyTimeline,
      'GET /users/alice': profile(null),
      'PUT /users/me/avatar': { status: 413, body: { message: 'Image too large' } },
    })
    renderApp('/u/alice')
    await screen.findByRole('button', { name: 'Change photo' })
    await userEvent.setup({ applyAccept: false }).upload(fileInput(), new File(['x'], 'a.gif', { type: 'image/gif' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported image type')
    expect(api.of('PUT', '/users/me/avatar')).toHaveLength(0)
    await userEvent.upload(fileInput(), png())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Image too large'))
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeEnabled()
  })

  it('does not show photo controls on another user profile', async () => {
    mockApi({
      'GET /auth/me': me,
      'GET /timeline': emptyTimeline,
      'GET /users/bob/tweets': emptyTimeline,
      'GET /users/bob': {
        status: 200,
        body: { id: 2, username: 'bob', name: 'Bob', bio: null, createdAt: alice.createdAt, avatarUrl: url, followersCount: 0, followingCount: 0, isFollowing: false },
      },
    })
    renderApp('/u/bob')
    await screen.findByRole('heading', { name: 'Bob' })
    expect(screen.queryByRole('button', { name: 'Change photo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument()
  })
})

describe('compose image object URLs under StrictMode (state updaters may run twice)', () => {
  async function renderStrict() {
    const { render } = await import('@testing-library/react')
    const { StrictMode } = await import('react')
    const { MemoryRouter } = await import('react-router')
    const { default: App } = await import('./App')
    return render(
      <StrictMode>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </StrictMode>,
    )
  }
  const created = () => Array.from({ length: urlCount }, (_, i) => `blob:mock-${i + 1}`)

  it('revokes every object URL it creates when the image is replaced and then removed', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    await renderStrict()
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png('a.png'))
    await userEvent.upload(fileInput(), png('b.png'))
    await userEvent.click(screen.getByRole('button', { name: 'Remove image' }))
    const revoked = revoke.mock.calls.map((call) => call[0])
    expect(created().length).toBeGreaterThan(0)
    expect(revoked.sort()).toEqual(created().sort())
  })

  it('revokes every object URL it creates on unmount', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    const { unmount } = await renderStrict()
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png('a.png'))
    unmount()
    expect(revoke.mock.calls.map((call) => call[0]).sort()).toEqual(created().sort())
  })

  it('creates exactly one object URL per chosen file', async () => {
    mockApi({ 'GET /auth/me': me, 'GET /timeline': emptyTimeline })
    await renderStrict()
    await screen.findByLabelText('Tweet text')
    await userEvent.upload(fileInput(), png('a.png'))
    await userEvent.upload(fileInput(), png('b.png'))
    expect(urlCount).toBe(2)
  })
})
