/** Initials (max 2) from the display name; falls back to the username. */
export function initialsOf(name: string, username: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const source = words.length > 0 ? words : [username]
  return source
    .slice(0, 2)
    .map((w) => Array.from(w)[0]!.toUpperCase())
    .join('')
}

/** Deterministic background colour derived from the (case-insensitive) username. 30% lightness keeps white initials >= 4.5:1 for every hue. */
export function avatarColor(username: string): string {
  let hash = 0
  for (const ch of username.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0
  return `hsl(${hash % 360} 55% 30%)`
}
