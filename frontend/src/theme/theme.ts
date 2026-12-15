export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

/** localStorage key of the explicit theme choice (a UI preference, not auth data). Keep in sync with index.html. */
export const THEME_KEY = 'theme'
export const MODE_ORDER: ThemeMode[] = ['system', 'light', 'dark']
export const MODE_LABEL: Record<ThemeMode, string> = { system: 'System', light: 'Light', dark: 'Dark' }

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** The system-preference query, or null where matchMedia does not exist. */
export function systemQuery(): MediaQueryList | null {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
  } catch {
    return null
  }
}

export function readStoredMode(): ThemeMode {
  try {
    const value = window.localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system' // storage blocked: behave as "no explicit choice"
  }
}

/** System means "no explicit choice": the key is removed. Storage failures are ignored (the theme still applies). */
export function storeMode(mode: ThemeMode): void {
  try {
    if (mode === 'system') window.localStorage.removeItem(THEME_KEY)
    else window.localStorage.setItem(THEME_KEY, mode)
  } catch {
    /* ignore */
  }
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
}

export function applyTheme(mode: ThemeMode, theme: ResolvedTheme): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.dataset.themeMode = mode
  root.style.colorScheme = theme
}
