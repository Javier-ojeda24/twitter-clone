import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import { AuthLayout } from '../components/Layout'
import { Button, ErrorMessage, Field, inputClass, PasswordInput } from '../components/ui'
import { validateRegister, type FieldErrors, type RegisterInput } from '../lib/validation'

const HINTS: Partial<Record<keyof RegisterInput, string>> = {
  username: '3-20 letters, numbers or underscores.',
  password: '8-128 characters.',
}

export function RegisterPage() {
  const navigate = useNavigate()
  const [values, setValues] = useState<RegisterInput>({ email: '', username: '', name: '', password: '' })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [serverError, setServerError] = useState('')
  const [busy, setBusy] = useState(false)

  const bind = (field: keyof RegisterInput) => ({
    id: field,
    value: values[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [field]: e.target.value }),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': [HINTS[field] && `${field}-hint`, errors[field] && `${field}-error`].filter(Boolean).join(' ') || undefined,
    className: inputClass,
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = validateRegister(values)
    setErrors(found)
    setServerError('')
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await api.register({ ...values, email: values.email.trim(), name: values.name.trim() })
      navigate('/login', { replace: true, state: { notice: 'Account created. Log in to continue.' } })
    } catch (err) {
      setServerError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h2 className="mb-1 text-xl font-semibold tracking-tight">Create your account</h2>
      <p className="mb-6 text-sm text-muted">It takes less than a minute.</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="email" label="Email" error={errors.email}>
          <input type="email" autoComplete="email" {...bind('email')} />
        </Field>
        <Field id="username" label="Username" hint={HINTS.username} error={errors.username}>
          <input autoComplete="username" autoCapitalize="none" {...bind('username')} />
        </Field>
        <Field id="name" label="Name" error={errors.name}>
          <input autoComplete="name" {...bind('name')} />
        </Field>
        <Field id="password" label="Password" hint={HINTS.password} error={errors.password}>
          <PasswordInput autoComplete="new-password" {...bind('password')} />
        </Field>
        <ErrorMessage>{serverError}</ErrorMessage>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Already registered? <Link to="/login" className="rounded-sm font-semibold text-accent underline underline-offset-2 hover:text-accent-hover">Log in</Link>
      </p>
    </AuthLayout>
  )
}
