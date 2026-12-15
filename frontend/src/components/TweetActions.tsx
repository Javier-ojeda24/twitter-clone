import type { ReactNode } from 'react'

/**
 * Subtle action row under a tweet. Today only real actions live here (delete);
 * T9b adds the like counter as another child. Children are 44px icon buttons.
 */
export function TweetActions({ children }: { children: ReactNode }) {
  return <div className="-mb-1 -ml-2 mt-1 flex items-center gap-1">{children}</div>
}
