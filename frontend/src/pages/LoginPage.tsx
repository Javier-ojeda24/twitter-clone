import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { AuthLayout } from '../components/Layout'
import { redirectTarget } from '../lib/redirect'
import { Button, ErrorMessage, Field, inputClass, Notice, PasswordInput } from '../components/ui'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const state = useLocation().state
  const notice = (state as { notice?: string } | null)?.notice
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!identifier.trim() || !password) return setError('Enter your email or username and your password.')
    setError('')
    setBusy(true)
    try {
      await login(identifier.trim(), password)
      navigate(redirectTarget(state), { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h2 className="mb-1 text-xl font-semibold tracking-tight">Log in</h2>
      <p className="mb-6 text-sm text-muted">Welcome back. Enter your details to continue.</p>
      {notice && (
        <div className="mb-4">
          <Notice>{notice}</Notice>
        </div>
      )}
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="identifier" label="Email or username">
          <input id="identifier" className={inputClass} autoComplete="username" autoCapitalize="none" value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field id="password" label="Password">
          <PasswordInput id="password" className={inputClass} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorMessage>{error}</ErrorMessage>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        No account? <Link to="/register" className="rounded-sm font-semibold text-accent underline underline-offset-2 hover:text-accent-hover">Register</Link>
      </p>
    </AuthLayout>
  )
}
