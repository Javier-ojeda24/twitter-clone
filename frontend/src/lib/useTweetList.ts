import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type TimelinePage, type Tweet } from '../api/endpoints'

export type Phase = 'loading' | 'ready' | 'error'
export type FetchPage = (cursor?: string | null) => Promise<TimelinePage>

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')

/**
 * Shared list state for Home and Profile (so they cannot drift): first page, "Load more" by cursor,
 * delete own, optimistic like toggle with rollback. `fetchPage` must be stable (module-level or memoized):
 * a new function restarts the list. Live (S25) handling is NOT here: only Home adds it (see useTimeline).
 */
export function useTweetList(fetchPage: FetchPage) {
  const [items, setItems] = useState<Tweet[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const pendingLikes = useRef(new Set<number>())
  const [attempt, setAttempt] = useState(0)
  const itemsRef = useRef<Tweet[]>([])
  const phaseRef = useRef<Phase>('loading')
  useEffect(() => {
    itemsRef.current = items
    phaseRef.current = phase
  })

  useEffect(() => {
    let cancelled = false
    fetchPage()
      .then((page) => {
        if (cancelled) return
        // Tweets added locally while the first page was loading stay on top (no duplicates).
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
  }, [fetchPage, attempt])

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
      const page = await fetchPage(nextCursor)
      setItems((prev) => [...prev, ...page.items.filter((t) => !prev.some((p) => p.id === t.id))])
      setNextCursor(page.nextCursor)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setLoadingMore(false)
    }
  }, [fetchPage, nextCursor, loadingMore])

  /** Rejects with the failure message (the confirmation dialog shows it and allows a retry); resolves once the tweet is gone. */
  const remove = useCallback(async (id: number) => {
    setError('')
    try {
      await api.deleteTweet(id)
    } catch (err) {
      throw new Error(messageOf(err))
    }
    setItems((prev) => prev.filter((t) => t.id !== id))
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

  return { items, setItems, itemsRef, phase, phaseRef, error, hasMore: nextCursor !== null, loadingMore, retry, loadMore, remove, toggleLike, pendingLikes }
}
