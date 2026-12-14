import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import { AuthLayout } from '../components/Layout'
import { Button, ErrorMessage, Field, inputClass } from '../components/ui'
import { validateRegister, type FieldErrors, type RegisterInput } from '../lib/validation'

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
    'aria-describedby': errors[field] ? `${field}-error` : undefined,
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
      <h2 className="mb-4 text-xl font-bold">Create your account</h2>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="email" label="Email" error={errors.email}>
          <input type="email" autoComplete="email" {...bind('email')} />
        </Field>
        <Field id="username" label="Username" error={errors.username}>
          <input autoComplete="username" autoCapitalize="none" {...bind('username')} />
        </Field>
        <Field id="name" label="Name" error={errors.name}>
          <input autoComplete="name" {...bind('name')} />
        </Field>
        <Field id="password" label="Password" error={errors.password}>
          <input type="password" autoComplete="new-password" {...bind('password')} />
        </Field>
        <ErrorMessage>{serverError}</ErrorMessage>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-600">
        Already registered? <Link to="/login" className="font-semibold text-sky-700 underline">Log in</Link>
      </p>
    </AuthLayout>
  )
}
