import { describe, expect, it } from 'vitest'
import { avatarColor, initialsOf } from './avatar'
import { redirectTarget } from './redirect'
import { formatAge } from './time'
import { codePointLength, validateRegister } from './validation'

describe('redirectTarget', () => {
  it.each([
    ['/'],
    ['/u/bob'],
    ['/u/bob?a=1#h'],
    ['/%2F%2Fevil'],
  ])('keeps the internal path %s', (from) => {
    expect(redirectTarget({ from })).toBe(from)
  })

  it.each([
    ['//evil.example'],
    ['/\\evil.example'],
    ['https://evil.example/x'],
    ['javascript:alert(1)'],
    ['u/bob'],
    [''],
    ['/\t/evil.example'],
    ['/\n/evil.example'],
    ['/ok\u0000'],
  ])('falls back to / for %j', (from) => {
    expect(redirectTarget({ from })).toBe('/')
  })

  it.each([[null], [undefined], [{}], [{ from: 42 }], [{ from: null }]])('falls back to / for state %j', (state) => {
    expect(redirectTarget(state)).toBe('/')
  })
})

describe('formatAge', () => {
  const now = Date.parse('2025-06-15T12:00:00Z')
  it.each([
    ['2025-06-15T11:59:40Z', 'now'],
    ['2025-06-15T11:55:00Z', '5m'],
    ['2025-06-15T09:00:00Z', '3h'],
    ['2025-06-13T12:00:00Z', '2d'],
    ['not a date', ''],
  ])('%s -> %s', (iso, expected) => {
    expect(formatAge(iso, now)).toBe(expected)
  })
  it('shows a calendar date after a week', () => {
    expect(formatAge('2025-05-01T12:00:00Z', now)).toMatch(/may|5/i)
  })
})

describe('initialsOf', () => {
  it.each([
    ['Alice Doe', 'alice', 'AD'],
    ['alice', 'alice', 'A'],
    ['Ana Maria Lopez', 'ana', 'AM'],
    ['  ', 'zed', 'Z'],
  ])('%s -> %s', (name, username, expected) => {
    expect(initialsOf(name, username)).toBe(expected)
  })
})

describe('avatarColor', () => {
  it('is deterministic and case-insensitive on the username', () => {
    expect(avatarColor('alice')).toBe(avatarColor('alice'))
    expect(avatarColor('Alice')).toBe(avatarColor('alice'))
  })
  it('differs between usernames (at least for these)', () => {
    expect(avatarColor('alice')).not.toBe(avatarColor('bob'))
  })
})

describe('codePointLength', () => {
  it('counts an emoji as one', () => {
    expect(codePointLength('a😀')).toBe(2)
  })
})

describe('validateRegister', () => {
  const ok = { email: 'a@b.co', username: 'abc', name: 'N', password: 'password' }
  it('accepts boundaries', () => {
    expect(validateRegister(ok)).toEqual({})
    expect(validateRegister({ ...ok, username: 'a'.repeat(20), name: 'n'.repeat(50), password: 'p'.repeat(128) })).toEqual({})
  })
  it.each([
    ['username', 'ab'],
    ['username', 'a'.repeat(21)],
    ['username', 'bad-name'],
    ['name', ''],
    ['name', 'n'.repeat(51)],
    ['password', 'p'.repeat(7)],
    ['password', 'p'.repeat(129)],
    ['email', 'nope'],
  ])('rejects %s=%s', (field, value) => {
    expect(validateRegister({ ...ok, [field]: value })).toHaveProperty(field)
  })
})
