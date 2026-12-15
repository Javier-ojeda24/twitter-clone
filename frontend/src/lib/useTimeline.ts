import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Tweet } from '../api/endpoints'
import type { RealtimeFrame } from './realtime'
import { useRealtime } from './realtimeContext'

type Phase = 'loading' | 'ready' | 'error'

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')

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

/**
 * Timeline state: first page, "Load more" by cursor, prepend on post, delete own, optimistic like toggle with rollback,
 * live S25 events (new tweets wait in `pending` behind a banner; deletes and like counts apply at once) and a silent resync after a reconnect.
 */
export function useTimeline() {
  const [items, setItems] = useState<Tweet[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const pendingLikes = useRef(new Set<number>())
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<Tweet[]>([])
  const itemsRef = useRef<Tweet[]>([])
  const pendingRef = useRef<Tweet[]>([])
  const phaseRef = useRef<Phase>('loading')
  const localAdds = useRef(new Set<number>()) // posted from this tab while a resync runs: never "deleted" by it
  useEffect(() => {
    itemsRef.current = items
    pendingRef.current = pending
    phaseRef.current = phase
  })

  useEffect(() => {
    let cancelled = false
    api
      .timeline()
      .then((page) => {
        if (cancelled) return
        // Tweets posted while the first page was loading stay on top (no duplicates).
        setItems((prev) => [...prev.filter((t) => !page.items.some((p) => p.id === t.id)), ...page.items])
        setNextCursor(page.nextCursor)
        setPhase('ready')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(messageOf(err))
        setPhase('error')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = useCallback(() => {
    setPhase('loading')
    setError('')
    setAttempt((n) => n + 1)
  }, [])

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    setError('')
    try {
      const page = await api.timeline(nextCursor)
      setItems((prev) => [...prev, ...page.items.filter((t) => !prev.some((p) => p.id === t.id))])
      setNextCursor(page.nextCursor)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setLoadingMore(false)
    }
  }, [nextCursor, loadingMore])

  const prepend = useCallback((tweet: Tweet) => {
    localAdds.current.add(tweet.id)
    setItems((prev) => [tweet, ...prev.filter((t) => t.id !== tweet.id)])
    setPending((prev) => prev.filter((t) => t.id !== tweet.id))
  }, [])

  const showPending = useCallback(() => {
    const fresh = pendingRef.current
    setItems((prev) => [...fresh.filter((t) => !prev.some((p) => p.id === t.id)).sort(newerFirst), ...prev])
    setPending([])
  }, [])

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
  }, [])

  const onFrame = useCallback((frame: RealtimeFrame) => {
    const { data } = frame
    if (frame.type === 'tweet.created') {
      if (!isTweet(data)) return
      if (itemsRef.current.some((t) => t.id === data.id) || pendingRef.current.some((t) => t.id === data.id)) return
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
  }, [])

  useRealtime({ onFrame, onReconnect: () => void resync() })

  const remove = useCallback(async (id: number) => {
    setError('')
    try {
      await api.deleteTweet(id)
      setItems((prev) => prev.filter((t) => t.id !== id))
    } catch (err) {
      setError(messageOf(err))
    }
  }, [])

  const toggleLike = useCallback(async (tweet: Tweet) => {
    if (pendingLikes.current.has(tweet.id)) return
    pendingLikes.current.add(tweet.id)
    const was = { likedByMe: tweet.likedByMe, likesCount: tweet.likesCount }
    const patch = (p: Partial<Tweet>) => setItems((prev) => prev.map((t) => (t.id === tweet.id ? { ...t, ...p } : t)))
    setError('')
    patch({ likedByMe: !was.likedByMe, likesCount: Math.max(0, was.likesCount + (was.likedByMe ? -1 : 1)) })
    try {
      await (was.likedByMe ? api.unlikeTweet(tweet.id) : api.likeTweet(tweet.id))
    } catch (err) {
      patch(was)
      setError(messageOf(err))
    } finally {
      pendingLikes.current.delete(tweet.id)
    }
  }, [])

  return { items, pending, showPending, phase, error, hasMore: nextCursor !== null, loadingMore, retry, loadMore, prepend, remove, toggleLike }
}
