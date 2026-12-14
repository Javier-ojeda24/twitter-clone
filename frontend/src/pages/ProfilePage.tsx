import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { api, type Profile } from '../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/PageHeader'
import { Button, ErrorMessage, Field, inputClass, Skeleton } from '../components/ui'
import { useIsFollowing } from '../lib/useIsFollowing'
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

  const onProfile = useCallback((next: ProfileUpdate) => {
    setLoaded((prev) =>
      prev?.profile ? { ...prev, profile: typeof next === 'function' ? next(prev.profile) : next } : prev,
    )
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
  return page(current.profile.name, <ProfileView profile={current.profile} own={own} viewer={user?.username ?? ''} onProfile={onProfile} />)
}

function ProfileSkeleton() {
  return (
    <div role="status" className="border-b border-line">
      <span className="sr-only">Loading profile…</span>
      <Skeleton className="h-28 rounded-none sm:h-40" />
      <div className="space-y-3 px-4 pb-6">
        <Skeleton className="-mt-10 size-20 rounded-full border-4 border-bg sm:-mt-14 sm:size-28" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-full" />
      </div>
    </div>
  )
}

function ProfileView({ profile, own, viewer, onProfile }: { profile: Profile; own: boolean; viewer: string; onProfile: (p: ProfileUpdate) => void }) {
  const { setUser } = useAuth()
  const [editing, setEditing] = useState(false)
  const joined = new Date(profile.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })

  return (
    <article className="border-b border-line">
      <div aria-hidden="true" className="h-28 bg-linear-to-br from-accent-soft to-sunken sm:h-40" />
      <div className="space-y-3 px-4 pb-4">
      <div className="flex items-start justify-between gap-3">
        <Avatar username={profile.username} name={profile.name} size="lg" className="-mt-10 ring-4 ring-bg sm:-mt-14" />
        <div className="pt-3">
          {own ? (
            !editing && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit profile
              </Button>
            )
          ) : (
            <FollowButton key={profile.username} target={profile.username} viewer={viewer} onProfile={onProfile} />
          )}
        </div>
      </div>
      <div className="min-w-0">
        <h1 className="break-words text-xl font-extrabold leading-6 tracking-tight">{profile.name}</h1>
        <p className="break-all text-muted">@{profile.username}</p>
      </div>
      {editing ? (
        <EditForm
          profile={profile}
          onCancel={() => setEditing(false)}
          onSaved={(u) => {
            onProfile({ ...profile, name: u.name, bio: u.bio })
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

function FollowButton({ target, viewer, onProfile }: { target: string; viewer: string; onProfile: (p: ProfileUpdate) => void }) {
  const check = useIsFollowing(viewer, target)
  const [local, setLocal] = useState<boolean | null>(null) // set by a successful follow/unfollow
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const following = local ?? (check.state === 'known' ? check.following : null)

  async function toggle() {
    const was = following === true
    setBusy(true)
    setError('')
    setNotice('')
    setLocal(!was) // optimistic
    try {
      await (was ? api.unfollow(target) : api.follow(target))
    } catch (err) {
      setLocal(was) // the action itself failed: roll back
      setError((err as Error).message)
      setBusy(false)
      return
    }
    // From here on the action took effect (204): never roll back, whatever the refresh does.
    try {
      onProfile(await api.profile(target)) // real counts from the server
    } catch {
      const delta = was ? -1 : 1
      onProfile((p) => ({
        ...p,
        followersCount: p.followersCount === undefined ? undefined : Math.max(0, p.followersCount + delta),
      }))
      setNotice('Saved, but the counts may be out of date.')
    }
    setBusy(false)
  }

  let label = 'Follow'
  if (following === null) label = check.state === 'unknown' ? 'Follow status unknown' : 'Checking…'
  else if (following) label = 'Unfollow'

  return (
    <div className="flex max-w-56 flex-col items-end gap-2 sm:max-w-xs">
      <Button variant={following ? 'secondary' : 'inverse'} disabled={busy || following === null} onClick={() => void toggle()}>
        {label}
      </Button>
      {following === null && check.state === 'unknown' && (
        <>
          <ErrorMessage>{`Could not check whether you follow @${target}.`}</ErrorMessage>
          <Button variant="secondary" onClick={check.retry}>
            Retry
          </Button>
        </>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      {notice && (
        <p role="status" className="text-sm text-muted">
          {notice}
        </p>
      )}
    </div>
  )
}
