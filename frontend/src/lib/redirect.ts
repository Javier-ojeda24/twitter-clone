const hasControlChar = (value: string) => [...value].some((ch) => ch.charCodeAt(0) <= 0x1f || ch.charCodeAt(0) === 0x7f)

/** Where to go after login: the path stored by ProtectedLayout in `state.from`, only when it is an internal path. */
export function redirectTarget(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from
  // One leading '/', never '//' (protocol-relative) and never a backslash variant: no absolute or foreign URLs.
  // Control characters are rejected too: browsers strip tabs and newlines, so '/\t/evil' would read as '//evil'.
  if (typeof from === 'string' && /^\/(?![/\\])/.test(from) && !hasControlChar(from)) return from
  return '/'
}
