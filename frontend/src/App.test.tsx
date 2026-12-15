import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { mockApi } from './test/api'
import { renderApp } from './test/renderApp'

describe('App', () => {
  it('shows the login screen with the app title when there is no session', async () => {
    mockApi({ 'GET /auth/me': { status: 401, body: { message: 'Unauthorized' } } })
    renderApp('/')

    expect(await screen.findByRole('heading', { level: 1, name: 'Twitter Clone' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })
})
