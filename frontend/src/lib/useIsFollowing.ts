import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/endpoints'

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

export type FollowCheck =
  | { state: 'loading' }
  | { state: 'known'; following: boolean }
  | { state: 'unknown'; retry: () => void }

/**
 * Whether `viewer` follows `target`.
 * TEMPORARY: this scan is the only place that infers it. When GET /users/:username returns `isFollowing`,
 * delete this file and read `profile.isFollowing` instead.
 * A failed scan is "unknown" (never a guessed `false`); 401s still reach the global handler through the
 * API client, other failures stay local to this hook.
 */
export function useIsFollowing(viewer: string, target: string): FollowCheck {
  const [attempt, setAttempt] = useState(0)
  const key = `${viewer}\n${target}\n${attempt}`
  const [result, setResult] = useState<{ key: string; following: boolean | null } | null>(null)

  useEffect(() => {
    let active = true
    findFollowing(viewer, target)
      .then((following) => active && setResult({ key, following }))
      .catch(() => active && setResult({ key, following: null }))
    return () => {
      active = false
    }
  }, [viewer, target, key])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  if (result?.key !== key) return { state: 'loading' }
  if (result.following === null) return { state: 'unknown', retry }
  return { state: 'known', following: result.following }
}
