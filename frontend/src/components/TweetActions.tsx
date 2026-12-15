import type { ReactNode } from 'react'

/**
 * Subtle action row under a tweet. Like toggle (with counter) and delete (own tweets) live here.
 * Children are 44px-high buttons.
 */
export function TweetActions({ children }: { children: ReactNode }) {
  return <div className="-mb-1 -ml-2 mt-1 flex items-center gap-1">{children}</div>
}
