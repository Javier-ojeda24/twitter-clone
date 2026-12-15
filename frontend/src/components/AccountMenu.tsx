import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { LogoutDialog } from './LogoutDialog'
import { ThemeToggle } from './ThemeToggle'

const itemClass = 'flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left text-[15px] font-bold hover:bg-hover'

/** Rail user card: avatar, name, @handle and a "..." menu (theme toggle, Log out). Keyboard: Enter/Space opens, arrows move, Escape closes. */
export function AccountMenu() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    items()[0]?.focus()
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const list = items()
        const at = list.indexOf(document.activeElement as HTMLElement)
        list[(at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus()
      } else if (e.key === 'Tab') setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  if (!user) return null
  return (
    <div ref={root} className="relative">
      {open && (
        <div role="menu" aria-label="Account" className="absolute bottom-full left-0 mb-2 w-64 overflow-hidden rounded-card border border-line bg-raised py-1 shadow-pop">
          <ThemeToggle role="menuitem" text className={itemClass} onClick={() => {
              setOpen(false)
              trigger.current?.focus() // the focused item unmounts: keep focus on the trigger
            }}
          />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              setConfirming(true)
            }}
            className={itemClass}
          >
            <Icon name="logout" />
            Log out
          </button>
        </div>
      )}
      {confirming && <LogoutDialog onClose={() => setConfirming(false)} returnFocusRef={trigger} />}
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu: ${user.name} @${user.username}`}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 rounded-full p-3 text-left hover:bg-sunken"
      >
        <Avatar username={user.username} name={user.name} size="sm" avatarUrl={user.avatarUrl} decorative />
        <span className="hidden min-w-0 flex-1 xl:block">
          <span className="block truncate text-[15px] font-bold leading-5">{user.name}</span>
          <span className="block truncate text-[15px] leading-5 text-muted">@{user.username}</span>
        </span>
        <Icon name="more" className="hidden size-5 xl:block" />
      </button>
    </div>
  )
}
