import { useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Tweet } from '../api/endpoints'
import { formatAge, formatDateTime } from '../lib/time'
import { Avatar } from './Avatar'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './Icon'
import { TweetActions } from './TweetActions'
import { IconButton } from './ui'

/** One tweet row: author (link to the profile), age, content as TEXT, like toggle + counter, delete when it is mine. */
export function TweetItem({ tweet, mine, onToggleLike, onDelete }: { tweet: Tweet; mine: boolean; onToggleLike: () => void; onDelete: () => Promise<unknown> }) {
  const { author } = tweet
  const [confirming, setConfirming] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <li className="flex gap-3 border-b border-line px-4 py-3 hover:bg-hover">
      <Avatar username={author.username} name={author.name} size="sm" avatarUrl={author.avatarUrl} decorative />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1 text-[15px] leading-5">
          <Link to={`/u/${author.username}`} className="min-w-0 break-words font-bold text-fg hover:underline">
            {author.name}
          </Link>
          <span className="min-w-0 break-all text-muted">@{author.username}</span>
          <time dateTime={tweet.createdAt} title={formatDateTime(tweet.createdAt)} className="shrink-0 text-muted before:mr-1 before:content-['·']">
            {formatAge(tweet.createdAt)}
          </time>
        </div>
        {/* Plain text child only: React escapes it. Never use dangerouslySetInnerHTML (content is stored raw). */}
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-5 text-fg">{tweet.content}</p>
        {tweet.imageUrl && <TweetImage src={tweet.imageUrl} authorName={author.name} />}
        <TweetActions>
          <button
            type="button"
            aria-label={tweet.likedByMe ? 'Unlike' : 'Like'}
            aria-pressed={tweet.likedByMe}
            onClick={onToggleLike}
            className={`group inline-flex min-h-11 items-center gap-0.5 rounded-full pr-2 text-[13px] tabular-nums ${tweet.likedByMe ? 'text-like' : 'text-muted hover:text-like'}`}
          >
            <span className="inline-flex size-9 items-center justify-center rounded-full transition-colors group-hover:bg-like/10">
              <Icon name="heart" className={`size-[18px] ${tweet.likedByMe ? 'fill-current' : ''}`} />
            </span>
            <span>{tweet.likesCount}</span>
          </button>
          {mine && (
            <IconButton ref={trigger} variant="danger" aria-label="Delete tweet" title="Delete tweet" onClick={() => setConfirming(true)}>
              <Icon name="trash" className="size-[18px]" />
            </IconButton>
          )}
        </TweetActions>
        {confirming && (
          <ConfirmDialog
            title="Delete tweet?"
            description="This can't be undone and it will be removed from your profile and the timelines of your followers."
            confirmLabel="Delete"
            busyLabel="Deleting…"
            destructive
            onConfirm={onDelete}
            onClose={() => setConfirming(false)}
            returnFocusRef={trigger}
          />
        )}
      </div>
    </li>
  )
}

/** Fixed 16:9 box (no layout shift while loading), capped height, cropped with object-cover. A broken file removes the box. */
function TweetImage({ src, authorName }: { src: string; authorName: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <div className="mt-3 aspect-video max-h-[512px] w-full overflow-hidden rounded-2xl border border-line bg-sunken">
      <img
        src={src}
        alt={`Image attached to ${authorName}'s tweet`}
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
        className="size-full object-cover"
      />
    </div>
  )
}
