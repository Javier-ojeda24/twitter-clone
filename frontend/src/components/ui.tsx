import { useState, type ComponentProps, type InputHTMLAttributes, type ReactNode } from 'react'
import { Icon } from './Icon'

export const inputClass =
  'block min-h-11 w-full rounded-control border border-line-strong bg-raised px-3.5 py-2 text-base text-fg placeholder:text-muted hover:border-fg/40 focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:outline-danger'

type Variant = 'primary' | 'destructive' | 'inverse' | 'secondary' | 'danger' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-fill text-accent-contrast hover:bg-fill-hover disabled:bg-line disabled:text-muted',
  destructive: 'bg-danger text-accent-contrast hover:bg-danger/90 disabled:bg-line disabled:text-muted',
  inverse: 'bg-inverse text-on-inverse hover:bg-inverse-hover disabled:bg-line disabled:text-muted',
  secondary: 'border border-line-strong bg-transparent text-fg hover:bg-hover disabled:opacity-50',
  danger: 'text-danger hover:bg-danger-soft disabled:opacity-50',
  ghost: 'text-fg hover:bg-sunken disabled:opacity-50',
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ComponentProps<'button'> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-[15px] font-bold ${VARIANTS[variant]} ${className}`}
    />
  )
}

/** Square 44px icon-only button. `aria-label` is required: the icon carries no name. */
export function IconButton({
  className = '',
  variant = 'ghost',
  ...props
}: ComponentProps<'button'> & { 'aria-label': string; variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${VARIANTS[variant]} ${className}`}
    />
  )
}

export function ErrorMessage({ children }: { children?: ReactNode }) {
  // The live region always exists so screen readers announce text when it appears.
  return (
    <div aria-live="assertive" role={children ? 'alert' : undefined}>
      {children && (
        <div className="flex items-start gap-2 rounded-control border border-danger/40 bg-danger-soft p-3 text-sm text-danger">
          <Icon name="alert" className="mt-0.5 size-4" />
          <span className="min-w-0 whitespace-pre-line break-words">{children}</span>
        </div>
      )}
    </div>
  )
}

/** Positive notice (role=status), e.g. "Account created". */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-control border border-success/40 bg-success-soft p-3 text-sm text-success">
      <Icon name="check" className="mt-0.5 size-4" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-danger">
          <Icon name="alert" className="mt-0.5 size-4" />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}

/** Password input with a show/hide toggle (the toggle is a separate, labelled button). */
export function PasswordInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={`${className} pr-12`} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-control text-muted hover:text-fg"
      >
        <Icon name={shown ? 'eyeOff' : 'eye'} />
      </button>
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-control bg-sunken ${className}`} />
}

/** Friendly empty state: icon, title, optional hint. */
export function EmptyState({ icon, title, children }: { icon: Parameters<typeof Icon>[0]['name']; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent-soft-fg">
        <Icon name={icon} className="size-6" />
      </span>
      <p className="text-lg font-bold text-fg">{title}</p>
      {children && <p className="max-w-xs text-sm text-muted">{children}</p>}
    </div>
  )
}
