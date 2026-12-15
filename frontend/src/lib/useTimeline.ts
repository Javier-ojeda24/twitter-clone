import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Tweet } from '../api/endpoints'
import type { RealtimeFrame } from './realtime'
import { useRealtime } from './realtimeContext'
import { useTweetList } from './useTweetList'

/** Newest first: createdAt desc, then id desc (same order as GET /timeline). Negative when `a` is newer. */
const newerFirst = (a: Tweet, b: Tweet) => {
  const d = Date.parse(b.createdAt) - Date.parse(a.createdAt)
  return d !== 0 && !Number.isNaN(d) ? d : b.id - a.id
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
function isTweet(v: unknown): v is Tweet {
  return (
    isObj(v) &&
    Number.isInteger(v.id) &&
    typeof v.content === 'string' &&
    typeof v.createdAt === 'string' &&
    isObj(v.author) &&
    typeof v.author.username === 'string' &&
    Number.isInteger(v.likesCount) &&
    typeof v.likedByMe === 'boolean'
  )
}

const fetchTimeline = (cursor?: string | null) => api.timeline(cursor)

/**
 * Home timeline: the shared list (useTweetList) plus prepend on post and the live S25 events
 * (new tweets wait in `pending` behind a banner; deletes and like counts apply at once; silent resync after a reconnect).
 */
export function useTimeline() {
  const list = useTweetList(fetchTimeline)
  const { items, setItems, itemsRef, phaseRef, pendingLikes } = list
  const [pending, setPending] = useState<Tweet[]>([])
  const pendingRef = useRef<Tweet[]>([])
  const localAdds = useRef(new Set<number>()) // posted from this tab while a resync runs: never "deleted" by it
  useEffect(() => {
    pendingRef.current = pending
  })

  const prepend = useCallback(
    (tweet: Tweet) => {
      localAdds.current.add(tweet.id)
      setItems((prev) => [tweet, ...prev.filter((t) => t.id !== tweet.id)])
      setPending((prev) => prev.filter((t) => t.id !== tweet.id))
    },
    [setItems],
  )

  const showPending = useCallback(() => {
    const fresh = pendingRef.current
    setItems((prev) => [...fresh.filter((t) => !prev.some((p) => p.id === t.id)).sort(newerFirst), ...prev])
    setPending([])
  }, [setItems])

  /** Silent first-page refetch after a reconnect: no loading phase, loaded pages kept. */
  const resync = useCallback(async () => {
    if (phaseRef.current !== 'ready') return
    localAdds.current.clear()
    let page
    try {
      page = await api.timeline()
    } catch {
      return // keep what we have; the next reconnect or action refreshes
    }
    const fresh = new Map(page.items.map((t) => [t.id, t]))
    const oldest = page.items.at(-1)
    // Items newer than the oldest of the page must be in the page; older ones live on pages that were not refetched.
    const inRange = (t: Tweet) => page.nextCursor === null || (oldest !== undefined && newerFirst(t, oldest) < 0)
    const inflight = new Set(pendingLikes.current)
    const known = new Set([...itemsRef.current, ...pendingRef.current].map((t) => t.id))
    setItems((prev) =>
      prev
        .filter((t) => fresh.has(t.id) || localAdds.current.has(t.id) || !inRange(t))
        .map((t) => {
          const f = fresh.get(t.id)
          return f && !inflight.has(t.id) ? { ...t, likesCount: f.likesCount, likedByMe: f.likedByMe } : t
        }),
    )
    setPending((prev) => [...prev.filter((t) => fresh.has(t.id) || !inRange(t)), ...page.items.filter((t) => !known.has(t.id))])
  }, [itemsRef, phaseRef, pendingLikes, setItems])

  const onFrame = useCallback((frame: RealtimeFrame) => {
    const { data } = frame
    if (frame.type === 'tweet.created') {
      if (!isTweet(data)) return
      // localAdds is set synchronously by prepend: itemsRef only catches up after the next render, so an echo of our own
      // tweet that arrives in between would otherwise show a banner for a tweet that is already in the list.
      if (localAdds.current.has(data.id) || itemsRef.current.some((t) => t.id === data.id) || pendingRef.current.some((t) => t.id === data.id)) return
      setPending((prev) => (prev.some((t) => t.id === data.id) ? prev : [...prev, data]))
    } else if (frame.type === 'tweet.deleted') {
      const id = data.id
      if (typeof id !== 'number') return
      setItems((prev) => (prev.some((t) => t.id === id) ? prev.filter((t) => t.id !== id) : prev))
      setPending((prev) => (prev.some((t) => t.id === id) ? prev.filter((t) => t.id !== id) : prev))
    } else if (frame.type === 'like.updated') {
      const { tweetId, likesCount } = data
      if (typeof tweetId !== 'number' || typeof likesCount !== 'number' || !Number.isInteger(likesCount) || likesCount < 0) return
      if (pendingLikes.current.has(tweetId)) return // own toggle in flight: the optimistic value wins
      setItems((prev) => prev.map((t) => (t.id === tweetId ? { ...t, likesCount } : t)))
    }
  }, [itemsRef, pendingLikes, setItems])

  useRealtime({ onFrame, onReconnect: () => void resync() })

  return {
    items,
    pending,
    showPending,
    phase: list.phase,
    error: list.error,
    hasMore: list.hasMore,
    loadingMore: list.loadingMore,
    retry: list.retry,
    loadMore: list.loadMore,
    prepend,
    remove: list.remove,
    toggleLike: list.toggleLike,
  }
}
