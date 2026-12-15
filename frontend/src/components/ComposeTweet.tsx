import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, type Tweet } from '../api/endpoints'
import { useAuth } from '../auth/useAuth'
import { IMAGE_ACCEPT, validateImage } from '../lib/image'
import { codePointLength, TWEET_MAX, validateTweet } from '../lib/validation'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { Button, ErrorMessage, IconButton } from './ui'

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
  const [image, setImage] = useState<{ file: File; url: string } | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const previewUrl = useRef<string | null>(null)
  const remaining = TWEET_MAX - codePointLength(text)
  const valid = validateTweet(text)

  // Autosize: grow with the content (up to the CSS max-height, then scroll).
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }, [text])

  // Object URLs live outside React's GC. Side effects (create/revoke) must NOT run inside a state
  // updater: React may call updaters twice (StrictMode), which would create a URL that is never stored.
  // previewUrl always holds the URL of the image currently in state; replaceImage is the only writer.
  function replaceImage(next: { file: File; url: string } | null) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = next?.url ?? null
    setImage(next)
  }
  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    },
    [],
  )

  function clearImage() {
    replaceImage(null)
  }

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // the same file can be chosen again after removing it
    if (!file) return
    const problem = validateImage(file)
    if (problem) {
      setError(problem)
      return
    }
    setError('')
    replaceImage({ file, url: URL.createObjectURL(file) })
  }

  useEffect(() => {
    if (focusKey) box.current?.focus()
  }, [focusKey])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      const tweet = await api.createTweet(text.trim(), image?.file)
      setText('')
      clearImage()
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
      {user && <Avatar username={user.username} name={user.name} avatarUrl={user.avatarUrl} decorative />}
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
        {image && (
          <div className="relative inline-block max-w-full">
            <img src={image.url} alt="Selected image preview" className="block max-h-72 max-w-full rounded-2xl border border-line object-cover" />
            <IconButton
              aria-label="Remove image"
              title="Remove image"
              onClick={clearImage}
              disabled={busy}
              className="absolute top-2 left-2 size-9 bg-black/70 text-white hover:bg-black/85"
            >
              <Icon name="close" className="size-[18px]" />
            </IconButton>
          </div>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <div className="flex items-center gap-3 border-t border-line py-2">
          <input ref={picker} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={pick} />
          <IconButton aria-label="Add image" title="Add image" disabled={busy} onClick={() => picker.current?.click()} className="-ml-2 text-accent hover:bg-accent-soft">
            <Icon name="image" />
          </IconButton>
          <span className="flex-1" />
          <Counter remaining={remaining} />
          <Button type="submit" disabled={!valid || busy}>
            Post
          </Button>
        </div>
      </div>
    </form>
  )
}
