import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Tweet } from '../api/endpoints'

type Phase = 'loading' | 'ready' | 'error'

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')

/** Timeline state: first page, "Load more" by cursor, prepend on post, delete own, optimistic like toggle with rollback. */
export function useTimeline() {
  const [items, setItems] = useState<Tweet[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const pendingLikes = useRef(new Set<number>())
  const [attempt, setAttempt] = useState(0)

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

  const prepend = useCallback((tweet: Tweet) => setItems((prev) => [tweet, ...prev.filter((t) => t.id !== tweet.id)]), [])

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

  return { items, phase, error, hasMore: nextCursor !== null, loadingMore, retry, loadMore, prepend, remove, toggleLike }
}
