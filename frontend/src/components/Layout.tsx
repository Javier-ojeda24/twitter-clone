import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { redirectTarget } from '../lib/redirect'
import { useMinWidth } from '../lib/useMinWidth'
import { AccountMenu } from './AccountMenu'
import { BrandMark, Icon } from './Icon'
import { ThemeToggle } from './ThemeToggle'
import { ErrorMessage } from './ui'

function LoadingScreen() {
  return (
    <div role="status" className="grid min-h-screen place-items-center bg-bg">
      <BrandMark className="size-12 animate-pulse" />
      <span className="sr-only">Loading…</span>
    </div>
  )
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-10 sm:px-6">
      <ThemeToggle className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-full border border-line-strong text-fg hover:bg-hover" />
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="mb-3 size-12" />
          <h1 className="text-3xl font-bold tracking-tight text-fg">Twitter Clone</h1>
          <p className="mt-1 text-sm text-muted">Short posts, real conversations.</p>
        </div>
        <div className="rounded-card border border-line bg-surface p-6 sm:p-8">{children}</div>
      </div>
    </div>
  )
}

/** Rail items (>= 640): icon + label from lg, icon only below. */
const railLink = ({ isActive }: { isActive: boolean }) =>
  `flex w-fit items-center gap-5 rounded-full p-3 text-xl hover:bg-hover lg:pr-6 ${isActive ? 'font-bold text-fg' : 'text-fg'}`

/** Bottom tab bar items (< 640). */
const tabBase = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium'
const tabLink = ({ isActive }: { isActive: boolean }) => `${tabBase} ${isActive ? 'text-accent' : 'text-muted hover:text-fg'}`

function BottomBar({ username }: { username: string }) {
  const { logout } = useAuth()
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
    >
      <NavLink to="/" end className={tabLink}>
        <Icon name="home" />
        Home
      </NavLink>
      <NavLink to="/search" className={tabLink}>
        <Icon name="search" />
        Search
      </NavLink>
      <NavLink to={`/u/${username}`} className={tabLink}>
        <Icon name="user" />
        Profile
      </NavLink>
      <ThemeToggle label className={`${tabBase} text-muted hover:text-fg`} />
      <button type="button" onClick={() => void logout()} className={`${tabBase} text-muted hover:text-danger`}>
        <Icon name="logout" />
        Log out
      </button>
    </nav>
  )
}

/** Left rail: brand, nav, Post pill, account card. */
function LeftRail({ username }: { username: string }) {
  return (
    <header className="sticky top-0 flex h-screen w-[72px] shrink-0 flex-col justify-between px-2 py-1 lg:w-[275px] lg:px-3">
      <div className="flex flex-col items-start gap-1">
        <Link to="/" aria-label="Twitter Clone" className="inline-flex size-[52px] items-center justify-center rounded-full hover:bg-hover">
          <BrandMark className="size-8" />
        </Link>
        <nav aria-label="Main" className="flex flex-col items-start gap-1">
          <NavLink to="/" end className={railLink}>
            <Icon name="home" className="size-7" />
            <span className="sr-only lg:not-sr-only">Home</span>
          </NavLink>
          <NavLink to="/search" className={railLink}>
            <Icon name="search" className="size-7" />
            <span className="sr-only lg:not-sr-only">Search</span>
          </NavLink>
          <NavLink to={`/u/${username}`} className={railLink}>
            <Icon name="user" className="size-7" />
            <span className="sr-only lg:not-sr-only">Profile</span>
          </NavLink>
        </nav>
        {/* Opens the composer on Home (focus handled by HomePage via location state) */}
        <Link
          to="/"
          state={{ compose: true }}
          className="mt-3 inline-flex size-[52px] items-center justify-center self-center rounded-full bg-inverse text-[17px] font-bold text-on-inverse hover:bg-inverse-hover lg:w-full lg:self-stretch"
        >
          <Icon name="compose" className="size-6 lg:hidden" />
          <span className="sr-only lg:not-sr-only">Post</span>
        </Link>
      </div>
      <div className="mb-2">
        <AccountMenu />
      </div>
    </header>
  )
}

/** Protected shell. < 640: bottom tab bar. 640-1023: icon rail. >= 1024: full rail. >= 1280: right rail slot (empty until real features exist). */
export function ProtectedLayout() {
  const { user, loading, logoutError } = useAuth()
  const location = useLocation()
  const wide = useMinWidth(40) // rem, like Tailwind's sm
  if (loading) return <LoadingScreen />
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />
  return (
    <div className="min-h-screen bg-bg text-fg">
      <div className="mx-auto flex w-full justify-center">
        {wide ? <LeftRail username={user.username} /> : <BottomBar username={user.username} />}
        <main className="min-h-screen w-full min-w-0 max-w-[600px] pb-20 sm:border-x sm:border-line sm:pb-0 lg:min-w-[600px]">
          {logoutError && (
            <div className="px-4 pt-3">
              <ErrorMessage>{logoutError}</ErrorMessage>
            </div>
          )}
          <Outlet />
        </main>
        <div aria-hidden="true" className="hidden w-[350px] shrink-0 xl:block" />
      </div>
    </div>
  )
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  const state = useLocation().state
  if (loading) return <LoadingScreen />
  if (user) return <Navigate to={redirectTarget(state)} replace />
  return <>{children}</>
}
