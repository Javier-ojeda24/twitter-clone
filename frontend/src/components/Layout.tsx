import { useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { useMinWidth } from '../lib/useMinWidth'
import { AccountMenu } from './AccountMenu'
import { Icon, XLogo } from './Icon'
import { RailPlaceholder } from './Placeholders'
import { RealtimeProvider } from './RealtimeProvider'
import { RightRail } from './RightRail'
import { ThemeToggle } from './ThemeToggle'
import { LogoutDialog } from './LogoutDialog'

function LoadingScreen() {
  return (
    <div role="status" className="grid min-h-screen place-items-center bg-bg">
      <XLogo className="size-12 animate-pulse text-fg" />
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
          <XLogo className="mb-3 size-12 text-fg" />
          <h1 className="text-3xl font-bold tracking-tight text-fg">Twitter Clone</h1>
          <p className="mt-1 text-sm text-muted">Short posts, real conversations.</p>
        </div>
        <div className="rounded-card bg-surface p-2 sm:border sm:border-line sm:p-8">{children}</div>
      </div>
    </div>
  )
}

/** Rail items (>= 640): icon + label from lg, icon only below. */
const railLink = ({ isActive }: { isActive: boolean }) =>
  `flex h-[50px] w-fit items-center gap-5 rounded-full px-3 text-xl hover:bg-sunken [@media(max-height:900px)]:h-11 xl:pr-6 ${isActive ? 'font-bold text-fg' : 'font-normal text-fg'}`

/** Bottom tab bar items (< 640). */
const tabBase = 'flex min-h-[53px] flex-1 items-center justify-center'
const tabLink = ({ isActive }: { isActive: boolean }) => `${tabBase} ${isActive ? 'text-fg' : 'text-muted hover:text-fg'}`

function BottomBar({ username }: { username: string }) {
  const [confirming, setConfirming] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
    >
      <NavLink to="/" end className={tabLink}>
        <Icon name="home" className="size-7" />
        <span className="sr-only">Home</span>
      </NavLink>
      <NavLink to="/search" className={tabLink}>
        <Icon name="search" className="size-7" />
        <span className="sr-only">Search</span>
      </NavLink>
      <NavLink to={`/u/${username}`} className={tabLink}>
        <Icon name="user" className="size-7" />
        <span className="sr-only">Profile</span>
      </NavLink>
      <ThemeToggle className={`${tabBase} text-muted hover:text-fg`} />
      <button ref={trigger} type="button" onClick={() => setConfirming(true)} className={`${tabBase} text-muted hover:text-danger`}>
        <Icon name="logout" className="size-7" />
        <span className="sr-only">Log out</span>
      </button>
      {confirming && <LogoutDialog onClose={() => setConfirming(false)} returnFocusRef={trigger} />}
    </nav>
  )
}

/** Floating Post button (< 640): opens/focuses the composer on Home, like the rail Post link. */
function Fab() {
  return (
    <Link
      to="/"
      state={{ compose: true }}
      className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 inline-flex size-14 items-center justify-center rounded-full bg-fill text-accent-contrast shadow-pop hover:bg-fill-hover sm:hidden"
    >
      <Icon name="compose" className="size-6" />
      <span className="sr-only">Post</span>
    </Link>
  )
}

/** Left rail: brand, nav, Post pill, account card. */
function LeftRail({ username }: { username: string }) {
  return (
    <header className="sticky top-0 flex h-screen w-[88px] shrink-0 flex-col justify-between overflow-y-auto px-2 py-1 xl:w-[275px] xl:px-3">
      <div className="flex flex-col items-start gap-0.5">
        <Link to="/" aria-label="Twitter Clone" className="inline-flex size-[52px] items-center justify-center rounded-full hover:bg-sunken">
          <XLogo className="size-7 text-fg" />
        </Link>
        <nav aria-label="Main" className="flex flex-col items-start gap-1">
          <NavLink to="/" end className={railLink}>
            <Icon name="home" className="size-7" />
            <span className="sr-only xl:not-sr-only">Home</span>
          </NavLink>
          <NavLink to="/search" className={railLink}>
            <Icon name="search" className="size-7" />
            <span className="sr-only xl:not-sr-only">Search</span>
          </NavLink>
          <RailPlaceholder icon="explore" label="Explore" />
          <RailPlaceholder icon="bell" label="Notifications" />
          <RailPlaceholder icon="follow" label="Follow" />
          <RailPlaceholder icon="mail" label="Chat" />
          <RailPlaceholder icon="phone" label="Calls" />
          <RailPlaceholder icon="slashCircle" label="Grok" />
          <RailPlaceholder icon="clock" label="History" />
          <RailPlaceholder icon="studio" label="Creator Studio" />
          <RailPlaceholder icon="article" label="Articles" />
          <RailPlaceholder icon="star" label="Premium" />
          <NavLink to={`/u/${username}`} className={railLink}>
            <Icon name="user" className="size-7" />
            <span className="sr-only xl:not-sr-only">Profile</span>
          </NavLink>
          <RailPlaceholder icon="moreCircle" label="More" />
        </nav>
        {/* Opens the composer on Home (focus handled by HomePage via location state) */}
        <Link
          to="/"
          state={{ compose: true }}
          className="mt-3 inline-flex size-[52px] items-center justify-center self-center rounded-full bg-inverse text-[17px] font-bold text-on-inverse hover:bg-inverse-hover xl:w-full xl:self-stretch"
        >
          <Icon name="compose" className="size-6 xl:hidden" />
          <span className="sr-only xl:not-sr-only">Post</span>
        </Link>
      </div>
      <div className="mb-2">
        <AccountMenu />
      </div>
    </header>
  )
}

/** Protected shell. < 640: top bar + bottom icon bar + FAB. >= 640: icon rail; >= 1280: labelled rail. >= 1000: right column (search + About). */
export function ProtectedLayout() {
  const { user, loading } = useAuth()
  const wide = useMinWidth(40) // rem, like Tailwind's sm
  const side = useMinWidth(62.5) // 1000px: right column
  if (loading) return <LoadingScreen />
  // No "return to" state on purpose (S27b): whoever logs in always lands on the feed.
  if (!user) return <Navigate to="/login" replace />
  return (
    // One socket per tab, alive only while this protected shell (= a logged-in user) is mounted.
    <RealtimeProvider>
      <div className="min-h-screen bg-bg text-fg">
        <div className="mx-auto flex w-full justify-center">
          {wide ? <LeftRail username={user.username} /> : <BottomBar username={user.username} />}
          <main className="min-h-screen w-full min-w-0 max-w-[600px] pb-24 sm:border-x sm:border-line sm:pb-0">
            <Outlet />
          </main>
          {side && <RightRail />}
          {!wide && <Fab />}
        </div>
      </div>
    </RealtimeProvider>
  )
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (user) return <Navigate to="/" replace />
  return <>{children}</>
}
