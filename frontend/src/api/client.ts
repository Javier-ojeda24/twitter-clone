/** Same-origin JSON client. The session lives in an HttpOnly cookie: JS never sees the token. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

/** Nest returns {message: string} or {message: string[]} (validation). */
function messageFrom(body: unknown, status: number): string {
  const m = (body as { message?: unknown } | null)?.message
  if (typeof m === 'string' && m) return m
  if (Array.isArray(m) && m.length > 0) return m.map(String).join('\n')
  return status >= 500 ? 'Something went wrong. Please try again.' : `Request failed (${status}).`
}

type Options = { body?: unknown; /** FormData is sent as multipart: the browser sets Content-Type with the boundary */ /** a 401 here is an answer (e.g. bad login), not an expired session */ expect401?: boolean }

export async function request<T = void>(method: string, path: string, options: Options = {}): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin' }
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      init.body = options.body
    } else {
      init.headers = { 'Content-Type': 'application/json' }
      init.body = JSON.stringify(options.body)
    }
  }
  let response: Response
  try {
    response = await fetch(`/api${path}`, init)
  } catch {
    throw new ApiError(0, 'Network error. Check your connection and try again.')
  }
  if (response.status === 204) return undefined as T
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  if (!response.ok) {
    if (response.status === 401 && !options.expect401) onUnauthorized?.()
    throw new ApiError(response.status, messageFrom(body, response.status))
  }
  return body as T
}
