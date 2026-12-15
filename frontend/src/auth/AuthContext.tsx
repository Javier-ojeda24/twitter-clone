import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, type User } from '../api/endpoints'
import { setUnauthorizedHandler } from '../api/client'
import { AuthContext } from './useAuth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [logoutError, setLogoutError] = useState('')

  useEffect(() => {
    let active = true
    api
      .me()
      .then((u) => active && setUserState(u))
      .catch(() => active && setUserState(null))
      .finally(() => active && setLoading(false))
    // Any later 401 means the session is gone: drop the user, route guards go to /login.
    setUnauthorizedHandler(() => {
      setUserState(null)
      setLogoutError('')
    })
    return () => {
      active = false
      setUnauthorizedHandler(null)
    }
  }, [])

  const login = useCallback(async (identifier: string, password: string) => {
    setUserState(await api.login(identifier, password))
    setLogoutError('')
  }, [])

  const logout = useCallback(async () => {
    setLogoutError('')
    try {
      await api.logout()
    } catch {
      // The HttpOnly cookie may still be valid: stay signed in instead of pretending to be logged out.
      setLogoutError('Could not log out. Please try again.')
      return
    }
    setUserState(null)
  }, [])

  const value = useMemo(() => ({ user, loading, login, logout, logoutError, setUser: setUserState }), [user, loading, login, logout, logoutError])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
