import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReferralWelcomeModal } from './ReferralWelcomeModal'
import '../i18n'

afterEach(() => {
  cleanup()
})

describe('ReferralWelcomeModal', () => {
  it('shows a centered confirmation with the applied referral code and closes on CTA or Escape', () => {
    const onClose = vi.fn()
    render(<ReferralWelcomeModal code="JUANMA-2026" onClose={onClose} />)

    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '¡Enhorabuena!' })).toHaveFocus()
    expect(screen.getByText(/Te has registrado usando el código/i)).toBeInTheDocument()
    expect(screen.getByText('JUANMA-2026')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '¡Genial!' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
