import { useState } from 'react'
import type { Tweet } from '../api/endpoints'
import { ComposeTweet } from '../components/ComposeTweet'
import { SessionTweets } from '../components/SessionTweets'

export function HomePage() {
  const [tweets, setTweets] = useState<Tweet[]>([])
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Home</h1>
      <ComposeTweet onPosted={(t) => setTweets((prev) => [t, ...prev])} />
      <SessionTweets tweets={tweets} onDeleted={(id) => setTweets((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  )
}
