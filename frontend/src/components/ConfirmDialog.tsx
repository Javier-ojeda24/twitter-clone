import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Button, ErrorMessage } from './ui'

export type ConfirmDialogProps = {
  title: string
  description: string
  confirmLabel: string
  /** Confirm button text while the async action runs, e.g. "Deleting…". */
  busyLabel: string
  cancelLabel?: string
  /** Style the confirm button as destructive (delete / remove). */
  destructive?: boolean
  /** Runs only after Confirm. A rejection keeps the dialog open with its message and allows a retry. */
  onConfirm: () => Promise<unknown>
  /** Called on Cancel, Escape, backdrop click and after a successful confirm: the parent unmounts the dialog. */
  onClose: () => void
  /** Focus goes here on close when the element focused at open time is gone (e.g. a menu item that unmounted). */
  returnFocusRef?: RefObject<HTMLElement | null>
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Lock body scroll while any dialog is open (counted, so nested/overlapping dialogs restore correctly). */
let scrollLocks = 0
let savedOverflow = ''
function lockScroll() {
  if (scrollLocks++ === 0) {
    savedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  return () => {
    if (--scrollLocks === 0) document.body.style.overflow = savedOverflow
  }
}

/**
 * Accessible modal confirmation (alertdialog). Render it only while open.
 * Portal to <body>; the rest of the page is inert + aria-hidden; Cancel (the safe action) is focused first;
 * Tab is trapped; Escape and the backdrop cancel (not while the action runs); focus returns to the trigger on close.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onClose,
  returnFocusRef,
}: ConfirmDialogProps) {
  const id = useId()
  const titleId = `${id}-title`
  const descId = `${id}-desc`
  const panel = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [host] = useState(() => document.createElement('div'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const busyRef = useRef(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Mount: portal host, make the rest of the page inert, lock scroll, focus Cancel; unmount: undo and restore focus.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const fallback = () => returnFocusRef?.current // read at close time on purpose: the trigger may be a new node by then
    document.body.appendChild(host)
    const others = Array.from(document.body.children).filter((el) => el !== host && !(el instanceof HTMLScriptElement))
    const previous = others.map((el) => [el, el.getAttribute('aria-hidden'), el.hasAttribute('inert')] as const)
    for (const el of others) {
      el.setAttribute('aria-hidden', 'true')
      el.setAttribute('inert', '')
    }
    const unlock = lockScroll()
    cancel.current?.focus()
    return () => {
      for (const [el, hidden, wasInert] of previous) {
        if (hidden === null) el.removeAttribute('aria-hidden')
        else el.setAttribute('aria-hidden', hidden)
        if (!wasInert) el.removeAttribute('inert')
      }
      unlock()
      host.remove()
      const target = opener?.isConnected && opener !== document.body ? opener : fallback()
      target?.focus()
    }
  }, [host, returnFocusRef])

  // Escape cancels; Tab / Shift+Tab never leave the dialog (also when focus fell to <body> because a button got disabled).
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (!busyRef.current) onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      const active = document.activeElement
      if (items.length === 0) {
        e.preventDefault()
        panel.current.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (!panel.current.contains(active) || active === panel.current) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  async function confirm() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    panel.current?.focus() // the confirm button is about to be disabled: keep focus inside the dialog
    try {
      await onConfirm()
    } catch (err) {
      busyRef.current = false
      setBusy(false)
      setError((err as Error).message || 'Something went wrong. Please try again.')
      return
    }
    onCloseRef.current()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyRef.current) onClose()
      }}
    >
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        aria-busy={busy}
        tabIndex={-1}
        className="w-full max-w-sm rounded-card border border-line bg-raised p-6 text-fg shadow-pop outline-none"
      >
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <p id={descId} className="mt-2 text-[15px] text-muted">
          {description}
        </p>
        <div className="mt-4">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancel} type="button" variant="secondary" disabled={busy} onClick={onClose} className="w-full sm:w-auto">
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'primary'}
            disabled={busy}
            onClick={() => void confirm()}
            className="w-full sm:w-auto"
          >
            {busy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    host,
  )
}
