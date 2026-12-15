import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Tweet } from '../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { codePointLength, TWEET_MAX, validateTweet } from '../lib/validation'
import { Avatar } from './Avatar'
import { Button, ErrorMessage } from './ui'

const RADIUS = 10
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** Circular progress + the remaining count (the number is the accessible value, the ring is decoration). */
function Counter({ remaining }: { remaining: number }) {
  const used = TWEET_MAX - remaining
  const progress = Math.min(Math.max(used / TWEET_MAX, 0), 1)
  const state = remaining < 0 ? 'danger' : remaining <= 20 ? 'warning' : 'ok'
  const stroke = { ok: 'text-accent', warning: 'text-warning', danger: 'text-danger' }[state]
  return (
    <div className="flex items-center gap-2">
      <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-[30px] -rotate-90 ${stroke}`}>
        <circle cx="12" cy="12" r={RADIUS} fill="none" stroke="var(--border)" strokeWidth="3" />
        <circle
          cx="12"
          cy="12"
          r={RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
        />
      </svg>
      <span
        id="tweet-counter"
        className={`min-w-8 text-sm tabular-nums ${state === 'danger' ? 'font-semibold text-danger' : state === 'warning' ? 'font-medium text-warning' : 'text-muted'}`}
      >
        {remaining}
      </span>
    </div>
  )
}

/** `focusKey` changes (e.g. the rail "Post" link) -> focus the textarea. */
export function ComposeTweet({ onPosted, focusKey }: { onPosted: (tweet: Tweet) => void; focusKey?: string }) {
  const { user } = useAuth()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const remaining = TWEET_MAX - codePointLength(text)
  const valid = validateTweet(text)

  // Autosize: grow with the content (up to the CSS max-height, then scroll).
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }, [text])

  useEffect(() => {
    if (focusKey) box.current?.focus()
  }, [focusKey])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      const tweet = await api.createTweet(text.trim())
      setText('')
      onPosted(tweet)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex gap-3 border-b border-line px-4 pt-3 pb-2"
    >
      {user && <Avatar username={user.username} name={user.name} decorative />}
      <div className="min-w-0 flex-1 space-y-3">
        <label htmlFor="tweet-text" className="sr-only">
          Tweet text
        </label>
        <textarea
          ref={box}
          id="tweet-text"
          rows={1}
          placeholder="What's happening?"
          className="block max-h-64 min-h-12 w-full resize-none bg-transparent py-2 text-xl text-fg placeholder:text-muted focus-visible:outline-none"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="tweet-counter"
        />
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex items-center justify-end gap-3 border-t border-line py-2">
          <Counter remaining={remaining} />
          <Button type="submit" disabled={!valid || busy}>
            Post
          </Button>
        </div>
      </div>
    </form>
  )
}
