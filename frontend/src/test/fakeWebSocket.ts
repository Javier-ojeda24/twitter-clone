import { act } from '@testing-library/react'
import { vi } from 'vitest'

/** Minimal controllable WebSocket stand-in: it never touches the network; tests drive open/message/close. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  url: string
  readyState = FakeWebSocket.CONNECTING
  onopen: ((ev: unknown) => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  onerror: ((ev: unknown) => void) | null = null
  closeCalls: { code?: number }[] = []

  constructor(url: string | URL) {
    this.url = String(url)
    FakeWebSocket.instances.push(this)
  }

  send() {}

  /** Client-initiated close (like the real one it ends with a close event). */
  close(code?: number) {
    this.closeCalls.push({ code })
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code: code ?? 1005 })
  }

  /** Test helpers: server side. */
  open() {
    act(() => {
      this.readyState = FakeWebSocket.OPEN
      this.onopen?.({})
    })
  }
  receive(frame: unknown) {
    act(() => this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) }))
  }
  serverClose(code = 1006) {
    act(() => {
      this.readyState = FakeWebSocket.CLOSED
      this.onclose?.({ code })
    })
  }
}

export function installFakeWebSocket() {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  return FakeWebSocket
}
