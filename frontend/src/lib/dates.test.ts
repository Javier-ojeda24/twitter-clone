import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatAge, formatDateTime, formatJoined } from './time'

afterEach(() => vi.restoreAllMocks())

describe('date formatting is en-US whatever the environment locale', () => {
  it('formatJoined: month name in English even when the browser is es-AR', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR')
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-AR'])
    expect(formatJoined('2026-12-15T12:00:00.000Z')).toBe('December 2026')
  })

  it('formatDateTime: en-US month/day/year with AM/PM even when the browser is es-AR', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR')
    expect(formatDateTime('2026-12-15T15:30:00.000Z')).toMatch(/^12\/15\/2026, \d{1,2}:30:00 [AP]M$/)
  })

  it('formatAge calendar dates are English (month abbreviation, no es-AR "dic")', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR')
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(formatAge('2026-12-01T12:00:00Z', now)).toBe('Dec 1')
    expect(formatAge('2025-12-01T12:00:00Z', now)).toBe('Dec 1, 2025')
  })

  it('does not call a locale-less date formatter (the process default locale is not used)', () => {
    const spy = vi.spyOn(Date.prototype, 'toLocaleDateString')
    const spy2 = vi.spyOn(Date.prototype, 'toLocaleString')
    formatJoined('2026-12-15T12:00:00.000Z')
    formatDateTime('2026-12-15T12:00:00.000Z')
    formatAge('2020-01-01T12:00:00Z', Date.parse('2026-12-20T12:00:00Z'))
    for (const call of [...spy.mock.calls, ...spy2.mock.calls]) expect(call[0]).toBe('en-US')
  })

  it('invalid dates give an empty string', () => {
    expect(formatJoined('nope')).toBe('')
    expect(formatDateTime('nope')).toBe('')
  })
})
