import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { api, type Profile } from '../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { Avatar } from '../components/Avatar'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/PageHeader'
import { TweetItem } from '../components/TweetItem'
import { Button, EmptyState, ErrorMessage, Field, inputClass, Skeleton } from '../components/ui'
import { IMAGE_ACCEPT, validateImage } from '../lib/image'
import { formatJoined } from '../lib/time'
import { useTweetList } from '../lib/useTweetList'
import { BIO_MAX, codePointLength } from '../lib/validation'

type Loaded = { username: string; status: 'ready' | 'notfound' | 'error'; profile?: Profile; error?: string }
type ProfileUpdate = Profile | ((p: Profile) => Profile)

export function ProfilePage() {
  const { username = '' } = useParams()
  const { user } = useAuth()
  // The result remembers which username it belongs to: after a route change the old profile is never shown for the new one.
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    let active = true
    api
      .profile(username)
      .then((profile) => active && setLoaded({ username, status: 'ready', profile }))
      .catch((err) => {
        if (!active) return
        if (err.status === 404) setLoaded({ username, status: 'notfound' })
        else setLoaded({ username, status: 'error', error: err.message })
      })
    return () => {
      active = false
    }
  }, [username])

  // `target` is the profile the update was computed for: a late answer is dropped if another profile is loaded now.
  const onProfile = useCallback((target: string, next: ProfileUpdate) => {
    setLoaded((prev) => {
      if (!prev?.profile || prev.profile.username.toLowerCase() !== target.toLowerCase()) return prev
      return { ...prev, profile: typeof next === 'function' ? next(prev.profile) : next }
    })
  }, [])

  const current = loaded?.username === username ? loaded : null
  const page = (title: string, body: React.ReactNode) => (
    <>
      <PageHeader title={title} back />
      {body}
    </>
  )
  if (!current) return page('Profile', <ProfileSkeleton />)
  if (current.status === 'notfound')
    return page(
      'Profile',
      <div className="flex flex-col items-center px-6 py-16 text-center">
        <span className="mb-4 flex size-14 items-center justify-center rounded-full bg-accent-soft text-accent-soft-fg">
          <Icon name="user" className="size-7" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight">User not found</h1>
        <p className="mt-2 break-words text-muted">There is no user @{username}.</p>
        <Link to="/" className="mt-6 inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-[15px] font-bold hover:bg-hover">
          Back to home
        </Link>
      </div>,
    )
  if (!current.profile) return page('Profile', <div className="p-4"><ErrorMessage>{current.error || 'Could not load the profile.'}</ErrorMessage></div>)

  // `own` comes from the loaded profile, not from the URL, so it can never disagree with what is on screen.
  const own = user?.username.toLowerCase() === current.profile.username.toLowerCase()
  return page(
    current.profile.name,
    <>
      <ProfileView profile={current.profile} own={own} onProfile={onProfile} />
      <ProfileTweets key={current.profile.username} username={current.profile.username} />
    </>,
  )
}

/** S26: the user's own tweets under the header. Same list logic as Home (useTweetList); no live events here (S25 is Home-only). */
function ProfileTweets({ username }: { username: string }) {
  const { user } = useAuth()
  const fetchPage = useCallback((cursor?: string | null) => api.userTweets(username, cursor), [username])
  const list = useTweetList(fetchPage)
  const { items, phase, error } = list
  return (
    <section>
      {error && (
        <div className="border-b border-line p-4">
          <ErrorMessage>{error}</ErrorMessage>
          {phase === 'error' && (
            <Button variant="secondary" className="mt-3" onClick={list.retry}>
              Retry
            </Button>
          )}
        </div>
      )}
      {!error && <ErrorMessage />}
      {phase === 'loading' && items.length === 0 && (
        <div role="status" aria-label="Loading tweets" className="space-y-4 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}
      {phase === 'ready' && items.length === 0 && <EmptyState icon="message" title="No tweets yet" />}
      {items.length > 0 && (
        <ul aria-label={`Tweets by ${username}`}>
          {items.map((t) => (
            <TweetItem key={t.id} tweet={t} mine={t.author.id === user?.id} onToggleLike={() => void list.toggleLike(t)} onDelete={() => list.remove(t.id)} />
          ))}
        </ul>
      )}
      {list.hasMore && (
        <div className="flex justify-center p-4">
          <Button variant="secondary" disabled={list.loadingMore} onClick={() => void list.loadMore()}>
            Load more
          </Button>
        </div>
      )}
    </section>
  )
}

function ProfileSkeleton() {
  return (
    <div role="status" className="border-b border-line">
      <span className="sr-only">Loading profile…</span>
      <Skeleton className="h-28 rounded-none sm:h-[200px]" />
      <div className="space-y-3 px-4 pb-6">
        <Skeleton className="-mt-9 size-[72px] rounded-full border-4 border-bg sm:-mt-16 sm:size-32" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  )
}

function ProfileView({ profile, own, onProfile }: { profile: Profile; own: boolean; onProfile: (target: string, p: ProfileUpdate) => void }) {
  const { setUser } = useAuth()
  const [editing, setEditing] = useState(false)
  const joined = formatJoined(profile.createdAt)

  return (
    <article className="border-b border-line">
      <div aria-hidden="true" className="h-28 bg-sunken sm:h-[200px]" />
      <div className="space-y-3 px-4 pb-4">
      <div className="flex items-start justify-between gap-3">
        <Avatar username={profile.username} name={profile.name} avatarUrl={profile.avatarUrl} size="lg" className="-mt-9 ring-4 ring-bg sm:-mt-16" />
        <div className="pt-3">
          {own ? (
            !editing && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit profile
              </Button>
            )
          ) : (
            <FollowButton key={profile.username} target={profile.username} isFollowing={profile.isFollowing === true} onProfile={onProfile} />
          )}
        </div>
      </div>
      {own && <PhotoControls profile={profile} onProfile={onProfile} />}
      <div className="min-w-0">
        <h1 className="break-words text-xl font-extrabold leading-6 tracking-tight">{profile.name}</h1>
        <p className="break-all text-muted">@{profile.username}</p>
      </div>
      {editing ? (
        <EditForm
          profile={profile}
          onCancel={() => setEditing(false)}
          onSaved={(u) => {
            onProfile(profile.username, { ...profile, name: u.name, bio: u.bio })
            setUser(u)
            setEditing(false)
          }}
        />
      ) : (
        profile.bio && <p className="whitespace-pre-wrap break-words text-fg">{profile.bio}</p>
      )}
      <p className="flex items-center gap-1.5 text-sm text-muted">
        <Icon name="calendar" className="size-4" />
        <span>Joined {joined}</span>
      </p>
      {profile.followersCount !== undefined && profile.followingCount !== undefined && (
        <dl className="flex gap-5 text-sm">
          <div className="flex items-baseline gap-1.5">
            <dt className="order-2 text-muted">followers</dt>
            <dd className="text-base font-bold tabular-nums text-fg">{profile.followersCount}</dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="order-2 text-muted">following</dt>
            <dd className="text-base font-bold tabular-nums text-fg">{profile.followingCount}</dd>
          </div>
        </dl>
      )}
      </div>
    </article>
  )
}

/** Own profile only: change / remove the photo. The new user body also goes to the auth context (account menu, compose box). */
function PhotoControls({ profile, onProfile }: { profile: Profile; onProfile: (target: string, p: ProfileUpdate) => void }) {
  const { setUser } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const removeTrigger = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  /** Applies the new user body everywhere. Throws on failure (the caller shows the message). */
  async function run(action: () => Promise<Awaited<ReturnType<typeof api.deleteAvatar>>>) {
    const u = await action()
    onProfile(profile.username, (p) => ({ ...p, avatarUrl: u.avatarUrl }))
    setUser(u)
  }

  async function upload(file: File) {
    setBusy(true)
    setError('')
    try {
      await run(() => api.uploadAvatar(file))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const problem = validateImage(file)
    if (problem) return setError(problem)
    void upload(file)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={pick} />
        <Button variant="secondary" className="min-h-9 px-4 py-1 text-sm" disabled={busy} onClick={() => input.current?.click()}>
          Change photo
        </Button>
        {profile.avatarUrl && (
          <Button ref={removeTrigger} variant="danger" className="min-h-9 px-4 py-1 text-sm" disabled={busy} onClick={() => setConfirming(true)}>
            Remove photo
          </Button>
        )}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      {confirming && (
        <ConfirmDialog
          title="Remove photo?"
          description="Your profile will go back to showing your initials."
          confirmLabel="Remove"
          busyLabel="Removing…"
          destructive
          onConfirm={() => run(() => api.deleteAvatar())}
          onClose={() => setConfirming(false)}
          returnFocusRef={removeTrigger}
        />
      )}
    </div>
  )
}

function EditForm({ profile, onCancel, onSaved }: { profile: Profile; onCancel: () => void; onSaved: (u: Awaited<ReturnType<typeof api.updateProfile>>) => void }) {
  const [name, setName] = useState(profile.name)
  const [bio, setBio] = useState(profile.bio ?? '')
  const [errors, setErrors] = useState<{ name?: string; bio?: string }>({})
  const [serverError, setServerError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found: { name?: string; bio?: string } = {}
    const n = codePointLength(name.trim())
    if (n < 1) found.name = 'Name is required.'
    else if (n > 50) found.name = 'Name must be at most 50 characters.'
    if (codePointLength(bio) > BIO_MAX) found.bio = `Bio must be at most ${BIO_MAX} characters.`
    setErrors(found)
    setServerError('')
    if (found.name || found.bio) return
    setBusy(true)
    try {
      onSaved(await api.updateProfile({ name: name.trim(), bio }))
    } catch (err) {
      setServerError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Field id="edit-name" label="Name" error={errors.name}>
        <input id="edit-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="edit-bio" label="Bio" error={errors.bio}>
        <textarea id="edit-bio" rows={3} className={inputClass} value={bio} onChange={(e) => setBio(e.target.value)} />
        <span className="block text-xs text-muted">{BIO_MAX - codePointLength(bio)} characters left</span>
      </Field>
      <ErrorMessage>{serverError}</ErrorMessage>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>Save</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function FollowButton({ target, isFollowing, onProfile }: { target: string; isFollowing: boolean; onProfile: (target: string, p: ProfileUpdate) => void }) {
  const [local, setLocal] = useState<boolean | null>(null) // optimistic value while a follow/unfollow is in flight
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const following = local ?? isFollowing

  async function toggle() {
    const was = following
    setBusy(true)
    setError('')
    setNotice('')
    setLocal(!was) // optimistic
    try {
      await (was ? api.unfollow(target) : api.follow(target))
    } catch (err) {
      setLocal(null) // the action itself failed: roll back to the profile's flag
      setError((err as Error).message)
      setBusy(false)
      return
    }
    // From here on the action took effect (204): never roll back, whatever the refresh does.
    try {
      onProfile(target, await api.profile(target)) // real counts and isFollowing from the server
    } catch {
      const delta = was ? -1 : 1
      onProfile(target, (p) => ({
        ...p,
        isFollowing: !was,
        followersCount: p.followersCount === undefined ? undefined : Math.max(0, p.followersCount + delta),
      }))
      setNotice('Saved, but the counts may be out of date.')
    }
    setLocal(null) // the profile now carries the new flag
    setBusy(false)
  }

  return (
    <div className="flex max-w-56 flex-col items-end gap-2 sm:max-w-xs">
      <Button variant={following ? 'secondary' : 'inverse'} disabled={busy} onClick={() => void toggle()}>
        {following ? 'Unfollow' : 'Follow'}
      </Button>
      <ErrorMessage>{error}</ErrorMessage>
      {notice && (
        <p role="status" className="text-sm text-muted">
          {notice}
        </p>
      )}
    </div>
  )
}
