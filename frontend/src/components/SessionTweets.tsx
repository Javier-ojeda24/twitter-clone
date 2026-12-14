import { useState } from 'react'
import { api, type Tweet } from '../api/endpoints'
import { Avatar } from './Avatar'
import { Button, ErrorMessage } from './ui'

/**
 * TEMPORARY (T9a): there is no timeline endpoint yet, so this lists only the tweets
 * posted in this browser session. T9b replaces this component with the real timeline.
 */
export function SessionTweets({ tweets, onDeleted }: { tweets: Tweet[]; onDeleted: (id: number) => void }) {
  const [error, setError] = useState('')

  async function remove(id: number) {
    setError('')
    try {
      await api.deleteTweet(id)
      onDeleted(id)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Your tweets this session</h2>
      <ErrorMessage>{error}</ErrorMessage>
      {tweets.length === 0 ? (
        <p className="text-slate-600">No tweets posted in this session yet.</p>
      ) : (
        <ul aria-label="Your tweets this session" className="space-y-3">
          {tweets.map((t) => (
            <li key={t.id} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <Avatar username={t.author.username} name={t.author.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-600">
                  <span className="font-semibold text-slate-900">{t.author.name}</span> @{t.author.username}
                </p>
                {/* Plain text child only: React escapes it. Never use dangerouslySetInnerHTML (content is stored raw). */}
                <p className="whitespace-pre-wrap break-words">{t.content}</p>
                <Button variant="danger" className="-ml-4 mt-1" onClick={() => void remove(t.id)}>
                  Delete tweet
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
