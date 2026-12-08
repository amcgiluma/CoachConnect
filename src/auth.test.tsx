import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { AuthProvider, useAuth } from './auth'
import { AuthModal } from './components/AuthModal'
import { supabase } from './lib/supabase'
import './i18n'

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void

let listener: AuthListener | null = null

vi.mock('./lib/supabase', () => ({
  hasSupabase: true,
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn((callback: AuthListener) => {
        listener = callback
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      }),
      updateUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1', email: 'recover@example.org' } }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}))

function RecoveryHarness() {
  const { user, passwordRecovery, clearPasswordRecovery } = useAuth()
  return (
    <div>
      <span data-testid="state">{passwordRecovery ? 'recovering' : 'normal'}</span>
      {passwordRecovery && user && (
        <AuthModal
          initialMode="reset"
          recoveryEmail={user.email ?? ''}
          onRecoveryComplete={clearPasswordRecovery}
          onClose={clearPasswordRecovery}
          onHelp={vi.fn()}
        />
      )}
    </div>
  )
}

afterEach(() => {
  cleanup()
  listener = null
  vi.clearAllMocks()
  window.history.replaceState({}, '', '/')
})

it('activates password recovery mode on PASSWORD_RECOVERY and clears it after updating password', async () => {
  render(
    <AuthProvider>
      <RecoveryHarness />
    </AuthProvider>,
  )

  expect(screen.getByTestId('state')).toHaveTextContent('normal')
  const recoverySession = {
    access_token: 'recovery-token',
    user: { id: 'user-1', email: 'recover@example.org' },
  } as unknown as Session

  act(() => {
    listener?.('PASSWORD_RECOVERY', recoverySession)
  })

  expect(await screen.findByRole('heading', { name: 'Crea una nueva contraseña.' })).toHaveFocus()
  expect(screen.getByTestId('state')).toHaveTextContent('recovering')

  fireEvent.change(screen.getByLabelText('Nueva contraseña'), { target: { value: 'NuevaPass2026!' } })
  fireEvent.change(screen.getByLabelText('Repite la nueva contraseña'), { target: { value: 'NuevaPass2026!' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nueva contraseña' }))

  await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'NuevaPass2026!' }))
  expect(screen.getByTestId('state')).toHaveTextContent('normal')
})
