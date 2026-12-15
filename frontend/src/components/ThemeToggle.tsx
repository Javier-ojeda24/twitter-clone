import { MODE_LABEL, MODE_ORDER } from '../theme/theme'
import { useTheme } from '../theme/useTheme'
import { Icon, type IconName } from './Icon'

const ICON: Record<string, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' }

/**
 * One button that cycles System -> Light -> Dark. Its accessible name states the current mode and the next one,
 * and the icon shows the current mode. `label` adds a short visible caption ("Theme"); `text` shows the current mode.
 */
export function ThemeToggle({
  className = '',
  label = false,
  text = false,
  role,
  onClick,
}: {
  className?: string
  label?: boolean
  text?: boolean
  role?: 'menuitem'
  onClick?: () => void
}) {
  const { mode, cycle } = useTheme()
  const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]!
  const name = `Theme: ${MODE_LABEL[mode]}. Switch to ${MODE_LABEL[next]}.`
  return (
    <button
      type="button"
      role={role}
      onClick={() => {
        cycle()
        onClick?.()
      }}
      aria-label={name}
      title={name}
      className={className}
    >
      <Icon name={ICON[mode]!} />
      {label && <span aria-hidden="true" className="text-xs font-medium">Theme</span>}
      {text && <span aria-hidden="true">Theme: {MODE_LABEL[mode]}</span>}
    </button>
  )
}
