import { avatarColor, initialsOf } from '../lib/avatar'

/** Avatar placeholder (S1): initials on a colour derived from the username. No image fetching. */
export function Avatar({ username, name, size = 'md' }: { username: string; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'size-9 text-sm', md: 'size-12 text-base', lg: 'size-20 text-2xl sm:size-24 sm:text-3xl' }
  return (
    <span
      role="img"
      aria-label={`Avatar of ${username}`}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${sizes[size]}`}
      style={{ backgroundColor: avatarColor(username) }}
    >
      {initialsOf(name, username)}
    </span>
  )
}
