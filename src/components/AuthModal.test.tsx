import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthApiError } from '@supabase/supabase-js'
import { AuthModal } from './AuthModal'
import { supabase } from '../lib/supabase'
import '../i18n'

vi.mock('../lib/supabase', () => ({
  hasSupabase: true,
  supabase: { auth: { signInWithPassword: vi.fn() } },
}))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('shows a support action when password login returns user_banned', async () => {
  vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({
    data: { user: null, session: null },
    error: new AuthApiError('User is banned', 403, 'user_banned'),
  })
  const onClose = vi.fn()
  const onHelp = vi.fn()

  render(<AuthModal onClose={onClose} onHelp={onHelp} />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'training@example.org' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'local-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))

  const heading = await screen.findByRole('heading', { name: 'Tu cuenta está suspendida' })
  expect(heading).toHaveFocus()
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Contactar con soporte' }))
  expect(onHelp).toHaveBeenCalledOnce()
})
