import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildServiceCategoryGroups,
  ServiceSpecialtyPicker,
  type RawCatalogCategory,
} from './ServiceSpecialtyPicker'
import { ServiceWizard, type ServiceWizardRecord } from './ServiceWizard'

const sampleRows: RawCatalogCategory[] = [
  { id: 'cat-fitness', slug: 'fitness', name_es: 'Fitness & fuerza', parent_id: null, sort_order: 1, active: true },
  { id: 'cat-martial', slug: 'martial', name_es: 'Artes marciales', parent_id: null, sort_order: 2, active: true },
  { id: 'cat-wellbeing', slug: 'wellbeing', name_es: 'Bienestar aplicado', parent_id: null, sort_order: 3, active: true },
  { id: 'sub-musc', slug: 'musculacion', name_es: 'Musculación', parent_id: 'cat-fitness', sort_order: 1, active: true },
  { id: 'sub-func', slug: 'funcional', name_es: 'Funcional', parent_id: 'cat-fitness', sort_order: 2, active: true },
  { id: 'sub-box', slug: 'boxeo', name_es: 'Boxeo', parent_id: 'cat-martial', sort_order: 1, active: true },
  { id: 'sub-muay', slug: 'muay-thai', name_es: 'Muay Thai', parent_id: 'cat-martial', sort_order: 2, active: true },
  { id: 'sub-nutri', slug: 'nutricion', name_es: 'Nutrición', parent_id: 'cat-wellbeing', sort_order: 1, active: true },
  { id: 'sub-archived', slug: 'archivada', name_es: 'Archivada', parent_id: 'cat-fitness', sort_order: 9, active: false },
]

const sampleGroups = buildServiceCategoryGroups(sampleRows)

afterEach(() => {
  cleanup()
})

describe('ServiceSpecialtyPicker', () => {
  it('organizes active specialties by parent category and hides subcategories until a category is chosen', () => {
    const onChange = vi.fn()
    render(<ServiceSpecialtyPicker groups={sampleGroups} value="" onChange={onChange} />)

    expect(screen.getByRole('tab', { name: /fitness & fuerza/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /artes marciales/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Boxeo' })).not.toBeInTheDocument()
    expect(screen.queryByText('Archivada')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /artes marciales/i }))
    expect(screen.getByRole('button', { name: 'Boxeo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Muay Thai' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Musculación' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Boxeo' }))
    expect(onChange).toHaveBeenCalledWith(
      'sub-box',
      expect.objectContaining({ id: 'sub-box', name: 'Boxeo', parentName: 'Artes marciales' }),
    )
  })

  it('filters specialties with accent-insensitive typing and supports keyboard selection', () => {
    const onChange = vi.fn()
    render(<ServiceSpecialtyPicker groups={sampleGroups} value="" onChange={onChange} />)

    const search = screen.getByRole('combobox')
    fireEvent.change(search, { target: { value: 'nutricion' } })

    expect(screen.getByRole('option', { name: /nutrición/i })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /boxeo/i })).not.toBeInTheDocument()

    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(
      'sub-nutri',
      expect.objectContaining({ id: 'sub-nutri', name: 'Nutrición', parentName: 'Bienestar aplicado' }),
    )
  })
})

describe('ServiceWizard', () => {
  it('unlocks steps progressively when creating a service and submits the full payload', async () => {
    const onSubmit = vi.fn()
    render(
      <ServiceWizard
        groups={sampleGroups}
        editing={null}
        busy={false}
        canCancel={false}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    )

    // Step 2 and Step 3 start locked when creating a new service
    const step2Btn = screen.getByRole('button', { name: /formato y precio/i })
    const step3Btn = screen.getByRole('button', { name: /horario y reglas/i })
    expect(step2Btn).toBeDisabled()
    expect(step3Btn).toBeDisabled()

    // Trying to continue without specialty/name shows validation and keeps step 1 active
    fireEvent.click(screen.getByRole('button', { name: /continuar/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/elige una especialidad/i)
    expect(step2Btn).toBeDisabled()

    // Search and choose Boxeo, fill name, choose presencial + travel
    const combobox = screen.getByRole('combobox')
    fireEvent.change(combobox, { target: { value: 'boxeo' } })
    fireEvent.click(screen.getByRole('option', { name: /boxeo/i }))
    fireEvent.change(screen.getByLabelText(/nombre de la oferta/i), { target: { value: 'Boxeo técnico 1:1' } })
    fireEvent.click(screen.getByRole('button', { name: /presencial entrenamiento cara a cara/i }))
    fireEvent.change(screen.getByLabelText(/zona pública aproximada/i), { target: { value: 'Chamberí, Madrid' } })

    fireEvent.click(screen.getByRole('button', { name: /continuar/i }))

    // Step 2 is now unlocked and visible
    expect(step2Btn).not.toBeDisabled()
    expect(screen.getByText('Tipo de oferta')).toBeInTheDocument()

    // Select flex_pack and enter price to see live per-session calculation
    fireEvent.click(screen.getByRole('button', { name: /bono flexible/i }))
    fireEvent.change(screen.getByLabelText(/precio total del paquete/i), { target: { value: '120' } })
    expect(screen.getByText(/equivale a/i)).toHaveTextContent('30,00 €')

    fireEvent.click(screen.getByRole('button', { name: /continuar/i }))

    // Step 3 is now unlocked with live summary
    expect(step3Btn).not.toBeDisabled()
    expect(screen.getByRole('region', { name: 'Resumen de la oferta' })).toBeInTheDocument()
    expect(screen.getByText('Artes marciales / Boxeo')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /crear oferta/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        category_id: 'sub-box',
        name: 'Boxeo técnico 1:1',
        mode: 'presencial',
        public_area_label: 'Chamberí, Madrid',
        offer_type: 'flex_pack',
        package_size: 4,
        price_cents: 12000,
        booking_mode: 'instant',
      }),
    )
  })

  it('allows jumping directly to any step when editing an existing service', () => {
    const existing: ServiceWizardRecord = {
      id: 'svc-1',
      category_id: 'sub-musc',
      name: 'Fuerza 1:1',
      description: 'Sesión individual de fuerza',
      mode: 'online',
      duration_minutes: 60,
      price_cents: 4000,
      package_size: 1,
      offer_type: 'single',
      booking_mode: 'instant',
      booking_window_days: 60,
      available_weekdays: [0, 1, 2, 3, 4],
      available_start_time: '09:00',
      available_end_time: '19:00',
    }
    render(
      <ServiceWizard
        groups={sampleGroups}
        editing={existing}
        busy={false}
        canCancel
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />,
    )

    const step3Btn = screen.getByRole('button', { name: /horario y reglas/i })
    expect(step3Btn).not.toBeDisabled()
    fireEvent.click(step3Btn)
    expect(screen.getByRole('region', { name: 'Resumen de la oferta' })).toBeInTheDocument()
  })
})

it('saves a custom period with one excluded week when editing', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-04T10:00:00'))
  try {
    const submit = vi.fn()
    render(<ServiceWizard groups={sampleGroups} editing={{
      id: 'svc-2', category_id: 'sub-musc', name: 'Fuerza', description: 'Entrenamiento',
      mode: 'online', duration_minutes: 60, price_cents: 3000, package_size: 1,
      offer_type: 'single', booking_mode: 'instant',
    }} busy={false} canCancel onCancel={vi.fn()} onSubmit={submit} />)
    fireEvent.click(screen.getByRole('button', { name: /horario y reglas/i }))
    fireEvent.change(screen.getByLabelText(/Hasta cuándo se puede reservar/), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2029-01-04' } })
    fireEvent.click(screen.getByText('Excluir semanas'))
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(submit.mock.calls[0][0]).toMatchObject({
      booking_start_date: '2027-01-04', booking_end_date: '2029-01-04', excluded_weeks: ['2027-01-11'],
    })
  } finally { vi.useRealTimers() }
})
