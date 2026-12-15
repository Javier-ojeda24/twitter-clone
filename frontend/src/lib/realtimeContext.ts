import { createContext, useContext, useEffect, useRef } from 'react'
import type { RealtimeFrame } from './realtime'

export type RealtimeHandlers = {
  onFrame?: (frame: RealtimeFrame) => void
  onReconnect?: () => void
}

type Subscribe = (handlers: RealtimeHandlers) => () => void

/** Default (no provider, e.g. logged-out pages): nothing is ever delivered. */
export const RealtimeContext = createContext<Subscribe>(() => () => {})

/** Subscribe to the layout's single socket while the component is mounted. Always calls the latest handlers. */
export function useRealtime(handlers: RealtimeHandlers) {
  const subscribe = useContext(RealtimeContext)
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })
  useEffect(
    () =>
      subscribe({
        onFrame: (frame) => latest.current.onFrame?.(frame),
        onReconnect: () => latest.current.onReconnect?.(),
      }),
    [subscribe],
  )
}
