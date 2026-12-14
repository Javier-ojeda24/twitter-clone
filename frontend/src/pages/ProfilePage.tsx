import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { api, type Profile } from '../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { Avatar } from '../components/Avatar'
import { Button, ErrorMessage, Field, inputClass } from '../components/ui'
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
  if (!current) return <p role="status" className="text-slate-600">Loading profile…</p>
  if (current.status === 'notfound')
    return (
      <div className="py-12 text-center">
        <h1 className="text-2xl font-bold">User not found</h1>
        <p className="mt-2 text-slate-600">There is no user @{username}.</p>
      </div>
    )
  if (!current.profile) return <ErrorMessage>{current.error || 'Could not load the profile.'}</ErrorMessage>

  // `own` comes from the loaded profile, not from the URL, so it can never disagree with what is on screen.
  const own = user?.username.toLowerCase() === current.profile.username.toLowerCase()
  return <ProfileView profile={current.profile} own={own} viewer={user?.username ?? ''} onProfile={onProfile} />
}

function ProfileView({ profile, own, viewer, onProfile }: { profile: Profile; own: boolean; viewer: string; onProfile: (p: ProfileUpdate) => void }) {
  const { setUser } = useAuth()
  const [editing, setEditing] = useState(false)
  const joined = new Date(profile.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long' })

  return (
    <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <Avatar username={profile.username} name={profile.name} size="lg" />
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
      <div>
        <h1 className="break-words text-2xl font-bold">{profile.name}</h1>
        <p className="text-slate-600">@{profile.username}</p>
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
        profile.bio && <p className="whitespace-pre-wrap break-words">{profile.bio}</p>
      )}
      <p className="text-sm text-slate-600">Joined {joined}</p>
      {profile.followersCount !== undefined && profile.followingCount !== undefined && (
        <dl className="flex gap-6 text-sm">
          <div className="flex gap-1">
            <dt className="order-2 text-slate-600">followers</dt>
            <dd className="font-semibold">{profile.followersCount}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="order-2 text-slate-600">following</dt>
            <dd className="font-semibold">{profile.followingCount}</dd>
          </div>
        </dl>
      )}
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
        <span className="text-xs text-slate-600">{BIO_MAX - codePointLength(bio)} characters left</span>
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
    <div className="flex flex-col items-end gap-2">
      <Button variant={following ? 'secondary' : 'primary'} disabled={busy || following === null} onClick={() => void toggle()}>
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
        <p role="status" className="text-sm text-slate-600">
          {notice}
        </p>
      )}
    </div>
  )
}
