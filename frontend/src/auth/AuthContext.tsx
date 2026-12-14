import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, type User } from '../api/endpoints'
import { setUnauthorizedHandler } from '../api/client'

type AuthState = {
  user: User | null
  loading: boolean
  login: (identifier: string, password: string) => Promise<void>
  logout: () => Promise<void>
  setUser: (user: User) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api
      .me()
      .then((u) => active && setUserState(u))
      .catch(() => active && setUserState(null))
      .finally(() => active && setLoading(false))
    // Any later 401 means the session is gone: drop the user, route guards go to /login.
    setUnauthorizedHandler(() => setUserState(null))
    return () => {
      active = false
      setUnauthorizedHandler(null)
    }
  }, [])

  const login = useCallback(async (identifier: string, password: string) => {
    setUserState(await api.login(identifier, password))
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setUserState(null)
    }
  }, [])

  const value = useMemo(() => ({ user, loading, login, logout, setUser: setUserState }), [user, loading, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
