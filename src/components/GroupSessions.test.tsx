import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { categories } from '../data'
import { getQuestionnaireSteps } from '../questionnaire'
import { GroupSessionPicker } from './GroupSessionPicker'
import { ServiceWizard } from './ServiceWizard'
import type { GroupSessionItem } from '../lib/groupSessions'

vi.mock('../auth', () => ({
  useAuth: () => ({ user: null }),
}))

const sampleSessions: GroupSessionItem[] = [
  {
    id: 'gs-1',
    service_id: 'svc-1',
    coach_id: 'coach-1',
    starts_at: '2026-12-20T18:00:00Z',
    ends_at: '2026-12-20T19:00:00Z',
    min_participants: 4,
    max_participants: 8,
    price_cents: 1500,
    min_check_at: '2026-12-19T18:00:00Z',
    final_confirm_at: '2026-12-20T06:00:00Z',
    status: 'open',
    meeting_provider: 'meet',
    confirmed_count: 2,
    pending_count: 0,
    seats_taken: 2,
    seats_remaining: 6,
    min_met: false,
    share_path: '/entrenadores/coach-1?training=svc-1&group=1&session=gs-1',
    service_name: 'HIIT grupal',
  },
  {
    id: 'gs-full',
    service_id: 'svc-1',
    coach_id: 'coach-1',
    starts_at: '2026-12-22T18:00:00Z',
    ends_at: '2026-12-22T19:00:00Z',
    min_participants: 4,
    max_participants: 4,
    price_cents: 1500,
    min_check_at: '2026-12-21T18:00:00Z',
    final_confirm_at: '2026-12-22T06:00:00Z',
    status: 'confirmed',
    meeting_provider: 'meet',
    confirmed_count: 4,
    pending_count: 0,
    seats_taken: 4,
    seats_remaining: 0,
    min_met: true,
    share_path: '/entrenadores/coach-1?training=svc-1&group=1&session=gs-full',
    service_name: 'HIIT grupal',
  },
]

const mockGroups = [
  {
    id: 'fitness',
    slug: 'fitness',
    name: 'Fitness y fuerza',
    subcategories: [
      {
        id: 'sub-hiit',
        slug: 'hiit',
        name: 'Entrenamiento funcional',
        parentId: 'fitness',
        parentSlug: 'fitness',
        parentName: 'Fitness y fuerza',
      },
    ],
  },
]

describe('COA-55 group trainings UI', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('includes format step (Individual, Grupal, Me da igual) in the questionnaire', () => {
    const steps = getQuestionnaireSteps(categories[0], {})
    const formatStep = steps.find((step) => step.key === 'format')
    expect(formatStep).toBeDefined()
    expect(formatStep?.options.map((opt) => opt.label)).toEqual(['Individual', 'Grupal', 'Me da igual'])
  })

  it('renders capacity bar, disables full sessions, and keeps reduced-group opt-in unchecked by default', () => {
    const onSelect = vi.fn()
    const onToggleReduced = vi.fn()

    render(
      <MemoryRouter>
        <GroupSessionPicker
          sessions={sampleSessions}
          loading={false}
          failed={false}
          selectedId="gs-1"
          acceptReducedGroup={false}
          onSelect={onSelect}
          onToggleReduced={onToggleReduced}
          onRetry={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('2/8 plazas')).toBeTruthy()
    expect(screen.getByText('Faltan 2 para confirmar')).toBeTruthy()
    expect(screen.getByText('Completa')).toBeTruthy()

    const radios = screen.getAllByRole('radio') as HTMLButtonElement[]
    expect(radios[0].disabled).toBe(false)
    expect(radios[1].disabled).toBe(true)

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(false)
    fireEvent.click(checkbox)
    expect(onToggleReduced).toHaveBeenCalledWith(true)
  })

  it('creates a group service with capacity and confirmation cutoffs in ServiceWizard', async () => {
    const onSubmit = vi.fn()
    render(
      <ServiceWizard
        groups={mockGroups}
        editing={null}
        busy={false}
        canCancel
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    )

    // Step 1: pick specialty and name
    fireEvent.click(screen.getByRole('tab', { name: /Fitness y fuerza/i }))
    fireEvent.click(screen.getByRole('button', { name: /Entrenamiento funcional/i }))
    fireEvent.change(screen.getByLabelText(/Nombre de la oferta/i), {
      target: { value: 'Funcional grupal' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }))

    // Step 2: select Grupal, min/max, price per seat
    fireEvent.click(screen.getByRole('button', { name: /Grupal/i }))
    fireEvent.change(screen.getByLabelText(/Mínimo de personas/i), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/Máximo de plazas/i), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/Precio por plaza/i), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }))

    // Step 3: shows live concrete example timeline for default cutoffs (24h / 12h) and submits
    expect(screen.getByText('Lunes 19:00')).toBeTruthy()
    expect(screen.getByText('Martes 07:00')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Crear oferta/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    const payload = onSubmit.mock.calls[0][0]
    const groupSchedule = onSubmit.mock.calls[0][2]
    expect(payload).toMatchObject({
      name: 'Funcional grupal',
      service_format: 'group',
      min_participants: 4,
      max_participants: 10,
      price_cents: 1800,
      offer_type: 'single',
      package_size: 1,
      booking_mode: 'instant',
      group_min_check_hours: 24,
      group_final_confirm_hours: 12,
    })
    expect(groupSchedule).toMatchObject({
      mode: 'recurring',
      weekdays: [1, 3],
      startsAt: '19:00',
    })
    expect(groupSchedule.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(groupSchedule.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(groupSchedule.endDate >= groupSchedule.startDate).toBe(true)
  })
})
