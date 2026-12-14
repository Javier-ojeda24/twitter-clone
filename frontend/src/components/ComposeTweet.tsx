import { useState, type FormEvent } from 'react'
import { api, type Tweet } from '../api/endpoints'
import { codePointLength, TWEET_MAX, validateTweet } from '../lib/validation'
import { Button, ErrorMessage, inputClass } from './ui'

export function ComposeTweet({ onPosted }: { onPosted: (tweet: Tweet) => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const remaining = TWEET_MAX - codePointLength(text)
  const valid = validateTweet(text)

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
    <form onSubmit={submit} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
      <label htmlFor="tweet-text" className="sr-only">
        Tweet text
      </label>
      <textarea
        id="tweet-text"
        rows={3}
        placeholder="What is happening?"
        className={`${inputClass} resize-none`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby="tweet-counter"
      />
      <ErrorMessage>{error}</ErrorMessage>
      <div className="flex items-center justify-end gap-3">
        <span id="tweet-counter" className={`text-sm tabular-nums ${remaining < 0 ? 'font-semibold text-red-700' : remaining <= 20 ? 'text-amber-700' : 'text-slate-600'}`}>
          {remaining}
        </span>
        <Button type="submit" disabled={!valid || busy}>
          Post
        </Button>
      </div>
    </form>
  )
}
