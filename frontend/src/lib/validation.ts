export const TWEET_MAX = 280
export const BIO_MAX = 160

export const codePointLength = (s: string) => Array.from(s).length

export type RegisterInput = { email: string; username: string; name: string; password: string }
export type FieldErrors = Partial<Record<keyof RegisterInput, string>>

export function validateRegister(v: RegisterInput): FieldErrors {
  const errors: FieldErrors = {}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) errors.email = 'Enter a valid email address.'
  if (v.username.length < 3 || v.username.length > 20) errors.username = 'Username must be 3-20 characters.'
  else if (!/^[A-Za-z0-9_]+$/.test(v.username)) errors.username = 'Username can only contain letters, numbers and underscores.'
  const nameLength = codePointLength(v.name.trim())
  if (nameLength < 1) errors.name = 'Name is required.'
  else if (nameLength > 50) errors.name = 'Name must be at most 50 characters.'
  if (v.password.length < 8 || v.password.length > 128) errors.password = 'Password must be 8-128 characters.'
  return errors
}

export function validateTweet(raw: string): boolean {
  const trimmed = raw.trim()
  return trimmed.length > 0 && codePointLength(raw) <= TWEET_MAX
}
