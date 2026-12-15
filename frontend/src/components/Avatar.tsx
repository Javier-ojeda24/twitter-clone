import { useState } from 'react'
import { avatarColor, initialsOf } from '../lib/avatar'

/**
 * Avatar placeholder (S1): initials on a colour derived from the username; the uploaded picture (S24) when `avatarUrl` is set,
 * with the initials as fallback if it is missing or fails to load.
 * `decorative` hides it from assistive tech when the name is already next to it (rail card, composer, tweet rows).
 */
export function Avatar({
  username,
  name,
  size = 'md',
  className = '',
  decorative = false,
  avatarUrl,
}: {
  username: string
  name: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
  decorative?: boolean
  avatarUrl?: string | null
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = !!avatarUrl && failed !== avatarUrl
  const sizes = { sm: 'size-10 text-sm', md: 'size-12 text-base', lg: 'size-[72px] text-3xl sm:size-32 sm:text-5xl' }
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `Avatar of ${username}` })}
      className={`inline-flex shrink-0 select-none overflow-hidden items-center justify-center rounded-full font-bold tracking-wide text-white ${sizes[size]} ${className}`}
      style={{ backgroundColor: avatarColor(username) }}
    >
      {showImage ? (
        <img src={avatarUrl} alt="" decoding="async" onError={() => setFailed(avatarUrl)} className="size-full object-cover" />
      ) : (
        initialsOf(name, username)
      )}
    </span>
  )
}
