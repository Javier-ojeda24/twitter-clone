import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { Button } from './ui'

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <h1 className="mb-6 text-center text-3xl font-bold text-sky-700">Twitter Clone</h1>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">{children}</div>
    </div>
  )
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 flex-1 items-center justify-center px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600 sm:flex-none sm:rounded-full ${isActive ? 'text-sky-700' : 'text-slate-600 hover:text-slate-900'}`

/** Protected shell. Mobile: bottom bar; sm and up: top bar. */
export function ProtectedLayout() {
  const { user, loading, logout } = useAuth()
  const location = useLocation()
  if (loading) return <p role="status" className="p-6 text-center text-slate-600">Loading…</p>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 flex items-center border-t border-slate-200 bg-white sm:sticky sm:top-0 sm:bottom-auto sm:gap-2 sm:border-t-0 sm:border-b sm:px-6"
      >
        <Link to="/" className="mr-auto hidden py-3 text-lg font-bold text-sky-700 sm:block">
          Twitter Clone
        </Link>
        <NavLink to="/" end className={linkClass}>
          Home
        </NavLink>
        <NavLink to={`/u/${user.username}`} className={linkClass}>
          Profile
        </NavLink>
        <Button variant="secondary" onClick={() => void logout()} className="mx-2 my-1 flex-1 sm:flex-none">
          Log out
        </Button>
      </nav>
      <main className="mx-auto w-full max-w-xl px-4 pt-4 pb-24 sm:px-6 sm:pb-8 lg:max-w-2xl lg:px-8 lg:pt-8">
        <Outlet />
      </main>
    </div>
  )
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <p role="status" className="p-6 text-center text-slate-600">Loading…</p>
  if (user) return <Navigate to="/" replace />
  return <>{children}</>
}
