import { describe, expect, it } from 'vitest'
import { avatarColor, initialsOf } from './avatar'
import { codePointLength, validateRegister } from './validation'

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
