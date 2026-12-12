import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { clearPromoStudioCache, DEFAULT_PROMO_STUDIO_CONFIG, type PromoStudioState } from '../lib/promoStudio'
import { CoachPromoStudio } from './CoachPromoStudio'

vi.mock('../lib/api', () => ({
  api: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

const SAMPLE_COACH = {
  userId: '11111111-2222-3333-4444-555555555555',
  displayName: 'Ana Martín',
  headline: 'Entrenamiento de fuerza y movilidad',
  city: 'Madrid',
  mode: 'both',
  rating: 4.9,
  reviewCount: 18,
  socialLinks: {
    instagram: 'https://www.instagram.com/ana.martin',
    website: 'https://anacoach.es',
  },
}

const SAMPLE_SERVICES = [
  {
    id: 'aaaa1111-bbbb-2222-cccc-333333333333',
    name: 'Sesión individual de fuerza',
    mode: 'in_person',
    duration_minutes: 60,
    price_cents: 4500,
    service_format: 'individual' as const,
  },
  {
    id: 'dddd4444-eeee-5555-ffff-666666666666',
    name: 'Movilidad en grupo',
    mode: 'both',
    duration_minutes: 50,
    price_cents: 1800,
    service_format: 'group' as const,
    min_participants: 3,
    max_participants: 8,
  },
]

function makeStudioState(overrides: Partial<PromoStudioState> = {}): PromoStudioState {
  return {
    verified: true,
    advanced_unlocked: false,
    qualified_invitations: 1,
    required_invitations: 3,
    referral_code: 'COA-ANA',
    recognitions: [
      { id: 'verified', code: 'verified', label: 'Verificado', category: 'status', icon_key: 'badge-check' },
      { id: 'featured', code: 'featured', label: 'Destacado', category: 'status', icon_key: 'award' },
      { id: 'milestone:pioneer', code: 'pioneer', label: 'Pionero', category: 'manual', icon_key: 'sparkles' },
      { id: 'referral:coach-conector-profesional', code: 'coach-conector-profesional', label: 'Conector profesional', category: 'referral', icon_key: 'handshake' },
    ],
    internal_rank: { tier: 'destacado_ss', code: 'SS', label: 'Destacado SS' },
    custom_photo_url: null,
    config: { ...DEFAULT_PROMO_STUDIO_CONFIG },
    ...overrides,
  }
}

describe('CoachPromoStudio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearPromoStudioCache()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('blocks unverified coaches and guides them to validation', async () => {
    vi.mocked(api).mockResolvedValueOnce(makeStudioState({ verified: false }))
    const onOpenTab = vi.fn()

    render(
      <MemoryRouter>
        <CoachPromoStudio coach={SAMPLE_COACH} services={SAMPLE_SERVICES} isVerified={false} onOpenTab={onOpenTab} />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Se activa en cuanto verifiquemos tu perfil profesional/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Revisar validación' }))
    expect(onOpenTab).toHaveBeenCalledWith('validation')
  })

  it('supports MVP formats, training QR links, voluntary rank opt-in, social toggle, and locked advanced kit', async () => {
    vi.mocked(api).mockResolvedValueOnce(makeStudioState())
    const onOpenTab = vi.fn()

    render(
      <MemoryRouter>
        <CoachPromoStudio coach={SAMPLE_COACH} services={SAMPLE_SERVICES} isVerified onOpenTab={onOpenTab} />
      </MemoryRouter>,
    )

    // Default story format -> PNG download only
    expect(await screen.findByRole('button', { name: /Descargar PNG/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Descargar PDF/i })).not.toBeInTheDocument()

    // Switch to Poster A4 -> PDF download only
    fireEvent.click(screen.getByRole('radio', { name: /Cartel A4/i }))
    expect(screen.getByRole('button', { name: /Descargar PDF/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Descargar PNG/i })).not.toBeInTheDocument()

    // Switch to Business Card -> both PNG and PDF + optional social links toggle
    fireEvent.click(screen.getByRole('radio', { name: /Tarjeta/i }))
    expect(screen.getByRole('button', { name: /Descargar PNG/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /PDF/i })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: /Redes sociales en la tarjeta/i })).toBeInTheDocument()

    // Voluntary internal rank opt-in starts disabled
    const rankSwitch = screen.getByRole('switch', { name: /Incluir mi rango \(Destacado SS\)/i })
    expect(rankSwitch).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(rankSwitch)
    expect(rankSwitch).toHaveAttribute('aria-checked', 'true')

    // Switch to group training -> QR destination URL preserves training + group=1 + ref=COA-ANA
    fireEvent.click(screen.getByRole('radio', { name: /Entrenamiento/i }))
    fireEvent.change(screen.getByLabelText('Entrenamiento'), {
      target: { value: SAMPLE_SERVICES[1].id },
    })
    expect(screen.getByText(/training=dddd4444-eeee-5555-ffff-666666666666&group=1&ref=COA-ANA&rp=coach/i)).toBeInTheDocument()

    // Diseño & Textos tabs show locked Kit avanzado with progress & link to Invitaciones
    fireEvent.click(screen.getByRole('tab', { name: /Diseño/i }))
    expect(screen.getByText(/1\/3 invitaciones/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /Textos/i }))
    expect(screen.getByText(/1\/3 invitaciones/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ir a Invitaciones' }))
    expect(onOpenTab).toHaveBeenCalledWith('referrals')

    // Share popover exposes direct social links with referral URL
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    fireEvent.click(screen.getByRole('button', { name: /Compartir/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: /WhatsApp/i }))
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://wa.me/?text='),
      '_blank',
      'noopener,noreferrer',
    )
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining('ref%3DCOA-ANA'),
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('unlocks advanced customization controls for Promotor profesional and saves configuration', async () => {
    vi.mocked(api)
      .mockResolvedValueOnce(
        makeStudioState({
          advanced_unlocked: true,
          qualified_invitations: 3,
        }),
      )
      .mockResolvedValueOnce({
        config: {
          ...DEFAULT_PROMO_STUDIO_CONFIG,
          palette_id: 'paper',
          layout_variant: 'qr-top',
        },
        custom_photo_url: null,
        updated_at: '2026-12-12T11:00:00Z',
      })

    render(
      <MemoryRouter>
        <CoachPromoStudio coach={SAMPLE_COACH} services={SAMPLE_SERVICES} isVerified />
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('tab', { name: /Diseño/i }))
    fireEvent.click(screen.getByRole('radio', { name: 'QR arriba' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Papel y tinta' }))

    // Switch to the second Diseño submenu ("Foto y datos") for visibility toggles & photo framing
    fireEvent.click(screen.getByRole('tab', { name: /Foto y datos/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Ubicación' }))

    // Dedicated Textos tab puts text editing right beside the preview without scrolling
    fireEvent.click(screen.getByRole('tab', { name: /Textos/i }))
    expect(screen.getByLabelText('Titular')).toBeInTheDocument()
    expect(screen.getByLabelText('Subtítulo')).toBeInTheDocument()
    expect(screen.getByLabelText('Llamada a la acción')).toBeInTheDocument()

    // Reset button appears once customized
    expect(screen.getByRole('button', { name: 'Restablecer diseño original' })).toBeInTheDocument()

    const saveBtn = screen.getByRole('button', { name: /^Guardar$/i })
    expect(saveBtn).not.toBeDisabled()
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/v1/coach/promo-studio/config',
        expect.objectContaining({ method: 'PUT' }),
      )
    })
  })
})
