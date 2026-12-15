import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, type UserHit } from '../api/endpoints'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { PageHeader } from '../components/PageHeader'
import { EmptyState, ErrorMessage, inputClass } from '../components/ui'

const DEBOUNCE_MS = 300
const MAX_QUERY = 50

export function SearchPage() {
  // The right-column search box opens /search?q=...: that value is the initial text (read once, like a default value).
  const [params] = useSearchParams()
  const [text, setText] = useState(() => (params.get('q') ?? '').slice(0, MAX_QUERY))
  // The answer is stored with the query it belongs to: a different (or blank) query simply shows nothing.
  const [result, setResult] = useState<{ q: string; hits: UserHit[] | null; error: string } | null>(null)
  const q = text.trim()
  const current = result?.q === q && q ? result : null
  const hits = current?.hits ?? null
  const error = current?.error ?? ''

  useEffect(() => {
    // A blank query never reaches the API.
    if (!q) return
    let cancelled = false
    const timer = setTimeout(() => {
      api
        .searchUsers(q)
        .then((res) => {
          if (!cancelled) setResult({ q, hits: res.items, error: '' })
        })
        .catch((err: unknown) => {
          if (!cancelled) setResult({ q, hits: null, error: err instanceof Error ? err.message : 'Something went wrong. Please try again.' })
        })
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [q])

  return (
    <>
      <PageHeader title="Search" heading />
      <div className="border-b border-line p-4">
        <label htmlFor="user-search" className="sr-only">
          Search users
        </label>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
          <input
            id="user-search"
            type="search"
            autoComplete="off"
            maxLength={MAX_QUERY}
            placeholder="Search by name or username"
            className={`${inputClass} rounded-full pl-11`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      </div>
      {error ? (
        <div className="p-4">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      ) : (
        <ErrorMessage />
      )}
      {hits && hits.length === 0 && <EmptyState icon="search" title="No users found." />}
      {hits && hits.length > 0 && (
        <ul aria-label="Search results">
          {hits.map((u) => (
            <li key={u.id} className="flex gap-3 border-b border-line px-4 py-3 hover:bg-hover">
              <Avatar username={u.username} name={u.name} size="sm" avatarUrl={u.avatarUrl} decorative />
              <div className="min-w-0 flex-1">
                <Link to={`/u/${u.username}`} className="block min-w-0 text-[15px] leading-5 hover:underline">
                  <span className="break-words font-bold text-fg">{u.name}</span>
                  <span className="ml-1 break-all text-muted">@{u.username}</span>
                </Link>
                {/* Text child only (bio is stored raw). */}
                {u.bio && <p className="mt-0.5 break-words text-[15px] leading-5 text-fg">{u.bio}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
