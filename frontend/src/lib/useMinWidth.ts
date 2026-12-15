import { useSyncExternalStore } from 'react'

/** True when the viewport is at least `rem` wide (rem, like Tailwind's breakpoints: sm = 40, lg = 64). False where matchMedia does not exist (tests, SSR). */
export function useMinWidth(rem: number): boolean {
  const query = `(min-width: ${rem}rem)`
  return useSyncExternalStore(
    (notify) => {
      const list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null
      list?.addEventListener('change', notify)
      return () => list?.removeEventListener('change', notify)
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false),
    () => false,
  )
}
