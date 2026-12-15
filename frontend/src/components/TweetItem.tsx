import { Link } from 'react-router'
import type { Tweet } from '../api/endpoints'
import { formatAge } from '../lib/time'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { TweetActions } from './TweetActions'
import { IconButton } from './ui'

/** One tweet row: author (link to the profile), age, content as TEXT, like toggle + counter, delete when it is mine. */
export function TweetItem({ tweet, mine, onToggleLike, onDelete }: { tweet: Tweet; mine: boolean; onToggleLike: () => void; onDelete: () => void }) {
  const { author } = tweet
  return (
    <li className="flex gap-3 border-b border-line px-4 py-3 hover:bg-hover">
      <Avatar username={author.username} name={author.name} size="sm" decorative />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1 text-[15px] leading-5">
          <Link to={`/u/${author.username}`} className="min-w-0 break-words font-bold text-fg hover:underline">
            {author.name}
          </Link>
          <span className="min-w-0 break-all text-muted">@{author.username}</span>
          <time dateTime={tweet.createdAt} title={new Date(tweet.createdAt).toLocaleString()} className="shrink-0 text-muted before:mr-1 before:content-['·']">
            {formatAge(tweet.createdAt)}
          </time>
        </div>
        {/* Plain text child only: React escapes it. Never use dangerouslySetInnerHTML (content is stored raw). */}
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-5 text-fg">{tweet.content}</p>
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
            <IconButton variant="danger" aria-label="Delete tweet" title="Delete tweet" onClick={onDelete}>
              <Icon name="trash" className="size-[18px]" />
            </IconButton>
          )}
        </TweetActions>
      </div>
    </li>
  )
}
