import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { createRealtimeClient, realtimeUrl } from '../lib/realtime'
import { RealtimeContext, type RealtimeHandlers } from '../lib/realtimeContext'

/** Owns the ONE socket of the tab. Mount it only while a user is logged in: unmounting (logout, 401, leaving) closes it. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const listeners = useRef(new Set<RealtimeHandlers>())

  useEffect(() => {
    const each = (fn: (h: RealtimeHandlers) => void) =>
      [...listeners.current].forEach((h) => {
        try {
          fn(h)
        } catch {
          // A faulty listener must not break the socket or the other listeners.
        }
      })
    const client = createRealtimeClient({
      url: realtimeUrl(),
      onFrame: (frame) => each((h) => h.onFrame?.(frame)),
      onReconnect: () => each((h) => h.onReconnect?.()),
    })
    return () => client.close()
  }, [])

  const subscribe = useCallback((handlers: RealtimeHandlers) => {
    listeners.current.add(handlers)
    return () => void listeners.current.delete(handlers)
  }, [])

  return <RealtimeContext.Provider value={subscribe}>{children}</RealtimeContext.Provider>
}
