import type { RefObject } from 'react'
import { useAuth } from '../auth/useAuth'
import { ConfirmDialog } from './ConfirmDialog'

/** "Log out?" confirmation shared by the rail account menu and the mobile bottom bar. Render only while open. */
export function LogoutDialog({ onClose, returnFocusRef }: { onClose: () => void; returnFocusRef?: RefObject<HTMLElement | null> }) {
  const { logout } = useAuth()
  return (
    <ConfirmDialog
      title="Log out?"
      description="You can log back in at any time."
      confirmLabel="Log out"
      busyLabel="Logging out…"
      onConfirm={logout}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
    />
  )
}
