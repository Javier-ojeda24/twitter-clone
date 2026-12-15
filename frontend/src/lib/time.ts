/** Every user-visible date uses this locale, never the browser's. */
export const DATE_LOCALE = 'en-US'

/** "December 2026" (profile "Joined"); empty for an invalid date. */
export function formatJoined(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(DATE_LOCALE, { year: 'numeric', month: 'long' })
}

/** "12/15/2026, 3:30:00 PM" (tooltip of a tweet time); empty for an invalid date. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(DATE_LOCALE)
}

/** Short, tweet-style age: "now", "5m", "3h", "2d", then a calendar date. */
export function formatAge(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const seconds = Math.max(0, Math.floor((now - then) / 1000))
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d`
  const date = new Date(then)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString(DATE_LOCALE, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
