import { createContext, useContext } from 'react'
import type { User } from '../api/endpoints'

export type AuthState = {
  user: User | null
  loading: boolean
  login: (identifier: string, password: string) => Promise<void>
  /** Never rejects: a failure keeps the user signed in and sets `logoutError`. */
  logout: () => Promise<void>
  logoutError: string
  setUser: (user: User) => void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
