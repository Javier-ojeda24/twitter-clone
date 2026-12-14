import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { applyTheme, MODE_ORDER, readStoredMode, resolveTheme, storeMode, systemQuery, type ThemeMode } from './theme'
import { ThemeContext } from './useTheme'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode)
  const [systemDark, setSystemDark] = useState(() => systemQuery()?.matches ?? false)

  // Live system changes (only matter while on "System", but tracking is cheap and keeps state truthful).
  useEffect(() => {
    const query = systemQuery()
    if (!query) return
    const onChange = (e: { matches: boolean }) => setSystemDark(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const resolved = resolveTheme(mode, systemDark)
  useLayoutEffect(() => applyTheme(mode, resolved), [mode, resolved])

  const setMode = useCallback((next: ThemeMode) => {
    storeMode(next)
    setModeState(next)
  }, [])
  const cycle = useCallback(() => {
    setMode(MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]!)
  }, [mode, setMode])

  const value = useMemo(() => ({ mode, resolved, setMode, cycle }), [mode, resolved, setMode, cycle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
