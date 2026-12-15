import { useState } from 'react'
import { api, type Tweet } from '../api/endpoints'
import { formatAge } from '../lib/time'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { TweetActions } from './TweetActions'
import { EmptyState, ErrorMessage, IconButton } from './ui'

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
    <section>
      <h2 className="border-b border-line px-4 py-3 text-[15px] font-bold">Your tweets this session</h2>
      {error && (
        <div className="border-b border-line p-4">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      )}
      {!error && <ErrorMessage />}
      {tweets.length === 0 ? (
        <EmptyState icon="message" title="No tweets posted in this session yet.">
          Write something above and it will show up here.
        </EmptyState>
      ) : (
        <ul aria-label="Your tweets this session">
          {tweets.map((t) => (
            <li key={t.id} className="flex gap-3 border-b border-line px-4 py-3 hover:bg-hover">
              <Avatar username={t.author.username} name={t.author.name} size="sm" decorative />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-1 text-[15px] leading-5">
                  <span className="min-w-0 break-words font-bold text-fg">{t.author.name}</span>
                  <span className="min-w-0 break-all text-muted">@{t.author.username}</span>
                  <time dateTime={t.createdAt} title={new Date(t.createdAt).toLocaleString()} className="shrink-0 text-muted before:mr-1 before:content-['·']">
                    {formatAge(t.createdAt)}
                  </time>
                </div>
                {/* Plain text child only: React escapes it. Never use dangerouslySetInnerHTML (content is stored raw). */}
                <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-5 text-fg">{t.content}</p>
                <TweetActions>
                  <IconButton variant="danger" aria-label="Delete tweet" title="Delete tweet" onClick={() => void remove(t.id)}>
                    <Icon name="trash" className="size-[18px]" />
                  </IconButton>
                </TweetActions>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
