import { useLocation } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { ComposeTweet } from '../components/ComposeTweet'
import { PageHeader } from '../components/PageHeader'
import { HomeTabs } from '../components/Placeholders'
import { TweetItem } from '../components/TweetItem'
import { Button, EmptyState, ErrorMessage, Skeleton } from '../components/ui'
import { useTimeline } from '../lib/useTimeline'

/** Live region always mounted (so the text is announced when it appears); in normal flow: it never shifts the sticky header or the bottom bar. */
function NewTweetsBanner({ count, onShow }: { count: number; onShow: () => void }) {
  return (
    <div role="status" aria-live="polite" aria-label="New tweets">
      {count > 0 && (
        <button
          type="button"
          onClick={onShow}
          className="min-h-11 w-full border-b border-line bg-bg px-4 py-3 text-[15px] text-accent hover:bg-hover"
        >
          Show {count > 50 ? '50+' : count} new {count === 1 ? 'tweet' : 'tweets'}
        </button>
      )}
    </div>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const timeline = useTimeline()
  const location = useLocation()
  // The rail "Post" link navigates here with state.compose: every click has a new location key -> focus the composer.
  const focusKey = (location.state as { compose?: boolean } | null)?.compose ? location.key : undefined
  const { items, phase, error } = timeline

  return (
    <>
      <PageHeader title="Home" heading />
      <HomeTabs />
      <ComposeTweet focusKey={focusKey} onPosted={timeline.prepend} />
      <section>
        <NewTweetsBanner
          count={timeline.pending.length}
          onShow={() => {
            timeline.showPending()
            window.scrollTo?.({ top: 0 })
          }}
        />
        {error && (
          <div className="border-b border-line p-4">
            <ErrorMessage>{error}</ErrorMessage>
            {phase === 'error' && (
              <Button variant="secondary" className="mt-3" onClick={timeline.retry}>
                Retry
              </Button>
            )}
          </div>
        )}
        {!error && <ErrorMessage />}
        {phase === 'loading' && items.length === 0 && (
          <div role="status" aria-label="Loading timeline" className="space-y-4 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        )}
        {phase === 'ready' && items.length === 0 && <EmptyState icon="message" title="Follow people to see their tweets here." />}
        {items.length > 0 && (
          <ul aria-label="Timeline">
            {items.map((t) => (
              <TweetItem
                key={t.id}
                tweet={t}
                mine={t.author.id === user?.id}
                onToggleLike={() => void timeline.toggleLike(t)}
                onDelete={() => timeline.remove(t.id)}
              />
            ))}
          </ul>
        )}
        {timeline.hasMore && (
          <div className="flex justify-center p-4">
            <Button variant="secondary" disabled={timeline.loadingMore} onClick={() => void timeline.loadMore()}>
              Load more
            </Button>
          </div>
        )}
      </section>
    </>
  )
}
