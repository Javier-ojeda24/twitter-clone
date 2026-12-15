import { createContext, useContext } from 'react'
import type { User } from '../api/endpoints'

export type AuthState = {
  user: User | null
  loading: boolean
  login: (identifier: string, password: string) => Promise<void>
  /** Rejects with "Could not log out. Please try again." and keeps the user signed in when the request fails (the HttpOnly cookie may still be valid). */
  logout: () => Promise<void>
  setUser: (user: User) => void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
