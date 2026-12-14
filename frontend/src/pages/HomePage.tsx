import { useState } from 'react'
import { useLocation } from 'react-router'
import type { Tweet } from '../api/endpoints'
import { ComposeTweet } from '../components/ComposeTweet'
import { PageHeader } from '../components/PageHeader'
import { SessionTweets } from '../components/SessionTweets'

export function HomePage() {
  const [tweets, setTweets] = useState<Tweet[]>([])
  const location = useLocation()
  // The rail "Post" link navigates here with state.compose: every click has a new location key -> focus the composer.
  const focusKey = (location.state as { compose?: boolean } | null)?.compose ? location.key : undefined
  return (
    <>
      <PageHeader title="Home" heading />
      <ComposeTweet focusKey={focusKey} onPosted={(t) => setTweets((prev) => [t, ...prev])} />
      <SessionTweets tweets={tweets} onDeleted={(id) => setTweets((prev) => prev.filter((t) => t.id !== id))} />
    </>
  )
}
