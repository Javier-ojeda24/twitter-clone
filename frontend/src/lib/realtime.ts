/** One WebSocket with automatic reconnection (S25f). Server -> client only: frames are JSON {type, data}. */
export type RealtimeFrame = { type: string; data: Record<string, unknown> }

type Options = {
  url: string
  onFrame: (frame: RealtimeFrame) => void
  /** Called when the socket opens again after having been open before (not on the first open). */
  onReconnect: () => void
}

const BASE_DELAY = 1000
const MAX_DELAY = 30000
/** The server closes with this code when the session is gone: reconnecting would be pointless. */
export const CLOSE_UNAUTHORIZED = 4401

export function realtimeUrl(loc: { protocol: string; host: string } = window.location): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/ws`
}

/** 1 s, 2 s, 4 s ... capped at 30 s; jitter only adds up to 20% (never beyond the cap). */
export function backoffDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(MAX_DELAY, BASE_DELAY * 2 ** attempt)
  return Math.min(MAX_DELAY, Math.round(base * (1 + 0.2 * random)))
}

function parseFrame(raw: unknown): RealtimeFrame | null {
  if (typeof raw !== 'string') return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const { type, data } = value as { type?: unknown; data?: unknown }
    if (typeof type !== 'string' || typeof data !== 'object' || data === null || Array.isArray(data)) return null
    return { type, data: data as Record<string, unknown> }
  } catch {
    return null
  }
}

export function createRealtimeClient({ url, onFrame, onReconnect }: Options): { close: () => void } {
  let socket: WebSocket | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let attempt = 0
  let everOpened = false
  let stopped = typeof WebSocket === 'undefined'

  const connect = () => {
    timer = null
    if (stopped) return
    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      schedule()
      return
    }
    socket = ws
    ws.onopen = () => {
      attempt = 0
      const again = everOpened
      everOpened = true
      if (again) onReconnect()
    }
    ws.onmessage = (event) => {
      const frame = parseFrame(event.data)
      if (frame) onFrame(frame)
    }
    ws.onclose = (event) => {
      if (socket === ws) socket = null
      if (stopped) return
      if (event.code === CLOSE_UNAUTHORIZED) {
        stopped = true
        return
      }
      schedule()
    }
  }

  const schedule = () => {
    if (stopped || timer !== null) return
    timer = setTimeout(connect, backoffDelay(attempt++))
  }

  connect()

  return {
    close() {
      stopped = true
      if (timer !== null) clearTimeout(timer)
      timer = null
      const ws = socket
      socket = null
      if (ws) {
        ws.onopen = ws.onmessage = ws.onclose = null
        ws.close()
      }
    },
  }
}
