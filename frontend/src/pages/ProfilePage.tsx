import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { api, type Profile } from '../api/endpoints'
import { useAuth } from '../auth/AuthContext'
import { Avatar } from '../components/Avatar'
import { Button, ErrorMessage, Field, inputClass } from '../components/ui'
import { BIO_MAX, codePointLength } from '../lib/validation'

const MAX_FOLLOW_PAGES = 20

/** The API has no isFollowing flag: look for the profile in the viewer's following list. */
async function findFollowing(viewer: string, target: string): Promise<boolean> {
  let cursor: string | undefined
  for (let page = 0; page < MAX_FOLLOW_PAGES; page++) {
    const result = await api.following(viewer, cursor)
    if (result.items.some((u) => u.username.toLowerCase() === target.toLowerCase())) return true
    if (!result.nextCursor) return false
    cursor = result.nextCursor
  }
  return false
}

export function ProfilePage() {
  const { username = '' } = useParams()
  const { user } = useAuth()
  const own = user?.username.toLowerCase() === username.toLowerCase()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'notfound' | 'error'>('loading')
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    setStatus('loading')
    api
      .profile(username)
      .then((p) => {
        if (!active) return
        setProfile(p)
        setStatus('ready')
      })
      .catch((err) => {
        if (!active) return
        if (err.status === 404) setStatus('notfound')
        else {
          setLoadError(err.message)
          setStatus('error')
        }
      })
    return () => {
      active = false
    }
  }, [username])

  if (status === 'loading') return <p role="status" className="text-slate-600">Loading profile…</p>
  if (status === 'notfound')
    return (
      <div className="py-12 text-center">
        <h1 className="text-2xl font-bold">User not found</h1>
        <p className="mt-2 text-slate-600">There is no user @{username}.</p>
      </div>
    )
  if (status === 'error' || !profile) return <ErrorMessage>{loadError || 'Could not load the profile.'}</ErrorMessage>

  return (
    <ProfileView
      profile={profile}
      own={own}
      viewer={user?.username ?? ''}
      onProfile={setProfile}
    />
  )
}

function ProfileView({ profile, own, viewer, onProfile }: { profile: Profile; own: boolean; viewer: string; onProfile: (p: Profile) => void }) {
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
          <FollowButton target={profile.username} viewer={viewer} onCounts={onProfile} />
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

function FollowButton({ target, viewer, onCounts }: { target: string; viewer: string; onCounts: (p: Profile) => void }) {
  const [following, setFollowing] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    findFollowing(viewer, target)
      .then((f) => active && setFollowing(f))
      .catch(() => active && setFollowing(false)) // unknown: idempotent endpoints make Follow safe
    return () => {
      active = false
    }
  }, [viewer, target])

  const toggle = useCallback(async () => {
    const was = following === true
    setBusy(true)
    setError('')
    setFollowing(!was) // optimistic, rolled back on failure
    try {
      await (was ? api.unfollow(target) : api.follow(target))
      onCounts(await api.profile(target)) // real counts from the server
    } catch (err) {
      setFollowing(was)
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }, [following, target, onCounts])

  return (
    <div className="flex flex-col items-end gap-2">
      <Button variant={following ? 'secondary' : 'primary'} disabled={busy || following === null} onClick={() => void toggle()}>
        {following ? 'Unfollow' : 'Follow'}
      </Button>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  )
}
