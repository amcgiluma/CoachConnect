import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import App, { AccountIdentity, AccountNavigation, BookingDetailsDialog, SessionCalendar, selectVariedReviews, type Profile, type PublicReview } from './App'
import { clearPublicCache } from './lib/publicCache'

afterEach(() => {
  clearPublicCache()
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('CoachConnect', () => {
  it('opens a complete booking detail from the session calendar', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-11T12:00:00+02:00'))
    const booking = {
      id: 'booking-1', starts_at: '2026-08-18T16:00:00+02:00', ends_at: '2026-08-18T17:00:00+02:00', status: 'confirmed', amount_cents: 3500,
      video_url: 'https://meet.google.com/example', notes: 'Trabajaremos técnica de sentadilla.', profiles: { display_name: 'Ana Cliente' },
      coach_services: { name: 'Fuerza 1:1', duration_minutes: 60, mode: 'online' as const },
    }
    const onSelect = vi.fn()
    const { rerender } = render(<SessionCalendar bookings={[booking]} perspective="coach" onSelect={onSelect} />)

    fireEvent.click(screen.getByRole('button', { name: /periodo siguiente/i }))
    fireEvent.click(screen.getByRole('button', { name: /ver detalles de fuerza 1:1 con ana cliente/i }))
    expect(onSelect).toHaveBeenCalledWith(booking)

    rerender(<BookingDetailsDialog booking={booking} perspective="coach" onClose={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Ana Cliente')
    expect(screen.getByRole('dialog')).toHaveTextContent('60 minutos')
    expect(screen.getByRole('dialog')).toHaveTextContent('35,00 €')
    expect(screen.getByRole('link', { name: /entrar a la videollamada/i })).toHaveAttribute('href', booking.video_url)
  })

  it('keeps completed and cancelled sessions visible on their calendar days', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-13T12:00:00+02:00'))
    const bookings = [
      {
        id: 'completed-1', starts_at: '2026-08-13T16:00:00+02:00', ends_at: '2026-08-13T17:00:00+02:00', status: 'completed', amount_cents: 3500,
        profiles: { display_name: 'Ana Cliente' }, coach_services: { name: 'Sesión completada', duration_minutes: 60, mode: 'online' as const },
      },
      {
        id: 'cancelled-1', starts_at: '2026-08-12T18:00:00+02:00', ends_at: '2026-08-12T19:00:00+02:00', status: 'cancelled', amount_cents: 3500,
        profiles: { display_name: 'Luis Cliente' }, coach_services: { name: 'Sesión cancelada', duration_minutes: 60, mode: 'online' as const },
      },
    ]

    render(<SessionCalendar bookings={bookings} perspective="coach" onSelect={vi.fn()} />)

    expect(screen.getByRole('button', { name: /ver detalles de sesión completada con ana cliente/i })).toHaveTextContent('Completada')
    expect(screen.getByRole('button', { name: /ver detalles de sesión cancelada con luis cliente/i })).toHaveTextContent('Cancelada')
  })

  it('shows coach availability exceptions alongside bookings and notifies controlled view changes', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const anchor = new Date('2026-08-13T00:00:00+02:00')
    vi.setSystemTime(new Date('2026-08-13T12:00:00+02:00'))
    const onViewChange = vi.fn()
    const onAnchorChange = vi.fn()
    render(
      <SessionCalendar
        bookings={[]}
        exceptions={[
          { id: 'ex-1', starts_at: '2026-08-13T09:00:00+02:00', ends_at: '2026-08-13T11:00:00+02:00', available: false, label: 'Médico' },
          { id: 'ex-2', starts_at: '2026-08-14T18:00:00+02:00', ends_at: '2026-08-14T20:00:00+02:00', available: true, label: 'Clase extra' },
        ]}
        perspective="coach"
        view="week"
        onViewChange={onViewChange}
        anchor={anchor}
        onAnchorChange={onAnchorChange}
        onSelect={vi.fn()}
      />,
    )

    expect(screen.getByText('Médico')).toBeInTheDocument()
    expect(screen.getByText('No disponible')).toBeInTheDocument()
    expect(screen.getByText('Clase extra')).toBeInTheDocument()
    expect(screen.getByText('Disponible extra')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mes' }))
    expect(onViewChange).toHaveBeenCalledWith('month')
    fireEvent.click(screen.getByRole('button', { name: /periodo siguiente/i }))
    expect(onAnchorChange).toHaveBeenCalled()
  })

  it.each([
    ['2026-09-01', '2026-08-26', 'Periodo anterior'],
    ['2026-08-26', '2026-09-02', 'Periodo siguiente'],
  ])('opens on %s even if the only booking is on %s', (today, bookingDate, navigation) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${today}T12:00:00+02:00`))
    const booking = {
      id: 'outside-current-week',
      starts_at: `${bookingDate}T16:00:00+02:00`,
      ends_at: `${bookingDate}T17:00:00+02:00`,
      status: 'confirmed',
      amount_cents: 3500,
      coach_services: { name: 'Fuerza', duration_minutes: 60, mode: 'online' as const },
    }

    render(<SessionCalendar bookings={[booking]} perspective="consumer" onSelect={vi.fn()} />)

    expect(screen.getAllByText('Sin sesiones')).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: navigation }))
    expect(screen.getByRole('button', { name: /ver detalles de fuerza/i })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(screen.getAllByText('Sin sesiones')).toHaveLength(7)
  })

  it('provides vertical client navigation with grouped settings and workspace switcher', () => {
    render(<MemoryRouter><AccountNavigation active="messages" /></MemoryRouter>)

    expect(screen.getByRole('link', { name: /mi entrenamiento/i })).toHaveAttribute('href', '/reservas')
    expect(screen.getByRole('link', { name: /mis mensajes/i })).toHaveAttribute('href', '/mensajes')
    expect(screen.getByRole('link', { name: /mi progreso/i })).toHaveAttribute('href', '/cuenta/recompensas')
    expect(screen.getByRole('link', { name: /together/i })).toHaveAttribute('href', '/cuenta/together')
    expect(screen.getByRole('link', { name: /ajustes de cuenta/i })).toHaveAttribute('href', '/cuenta')
    expect(screen.getByRole('link', { name: /área profesional/i })).toHaveAttribute('href', '/profesional')
    expect(screen.getByRole('link', { name: /mis mensajes/i })).toHaveAttribute('aria-current', 'page')
  })

  it('always returns to the initial home screen when clicking the CoachConnect brand icon', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('radio', { name: /fitness y fuerza/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    expect(screen.getByRole('heading', { name: /qué tipo de entrenamiento buscas/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: /volver a coachconnect/i }))
    expect(screen.getByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')

    fireEvent.click(screen.getByRole('link', { name: /eres entrenador/i }))
    expect(window.location.pathname).toBe('/profesional')

    fireEvent.click(screen.getByRole('link', { name: /volver a coachconnect/i }))
    expect(screen.getByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  it('focuses profile editing at the end of the name and truly discards changes', async () => {
    const profile: Profile = { id: 'profile-1', display_name: 'María López', role: 'consumer', email: 'maria@example.com', city: 'Granada' }
    render(<AccountIdentity profile={profile} userId="user-1" onSaved={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /editar datos/i }))
    const name = screen.getByLabelText(/nombre visible/i) as HTMLInputElement
    await waitFor(() => expect(name).toHaveFocus())
    expect(name.selectionStart).toBe(profile.display_name.length)
    expect(screen.queryByRole('textbox', { name: /correo de la cuenta/i })).not.toBeInTheDocument()
    expect(screen.getAllByText(profile.email!)).toHaveLength(2)

    fireEvent.change(name, { target: { value: 'Nombre provisional' } })
    fireEvent.click(screen.getAllByRole('button', { name: /descartar cambios/i })[1])
    expect(screen.queryByLabelText(/nombre visible/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /editar datos/i }))
    expect(screen.getByLabelText(/nombre visible/i)).toHaveValue(profile.display_name)
  })

  it('starts the matching questionnaire from a category', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Fitness y fuerza', checked: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    expect(screen.getByRole('heading', { name: /qué tipo de entrenamiento buscas/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /musculación/i }))
    expect(screen.getByRole('heading', { name: /prefieres entrenar solo o en grupo/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /grupal/i }))
    expect(screen.getByRole('heading', { name: /cómo quieres entrenar/i })).toBeInTheDocument()
  })

  it('does not replace a database error with sample coaches', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Supabase no disponible'))
    window.history.pushState({}, '', '/buscar?category=fitness')

    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar los entrenamientos.')
    expect(screen.getByRole('alert')).toHaveTextContent('Supabase no disponible')
    expect(screen.queryByText('Inés Martín')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('preserves the matching session when changing mode or returning from a training', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          { id: 'marcos-sanz', name: 'Marcos Sanz', specialty: 'Fuerza con Marcos', category: 'fitness', mode: 'hibrido',
            city: 'Madrid', rating: 4.9, reviews: 20, price_from: 30, verified: true, responds_now: false, specialties: [], languages: [], match_reasons: [] },
          { id: 'ines-martin', name: 'Inés Martín', specialty: 'Fuerza con Inés', category: 'fitness', mode: 'hibrido',
            city: 'Madrid', rating: 4.9, reviews: 20, price_from: 30, verified: true, responds_now: false, specialties: [], languages: [], match_reasons: [] },
        ],
        relaxed_filter: null,
      }),
    } as Response)
    window.history.pushState({}, '', '/buscar?category=fitness')
    render(<App />)

    const result = await screen.findByRole('link', { name: /fuerza con marcos/i })
    const sessionId = new URLSearchParams(window.location.search).get('sid')
    expect(sessionId).toMatch(/^[a-f0-9]{32}$/)
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/matching/search'))).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    fireEvent.change(screen.getByLabelText('Modalidad'), { target: { value: 'Online' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar filtros' }))
    expect(new URLSearchParams(window.location.search).get('sid')).toBe(sessionId)
    fireEvent.click(result)
    const back = await screen.findByRole('link', { name: /volver a resultados/i })
    expect(back).toHaveAttribute('href', expect.stringContaining(`sid=${sessionId}`))
    fireEvent.click(back)
    expect(await screen.findAllByRole('link', { name: /fuerza con (marcos|inés)/i })).toEqual([
      screen.getByRole('link', { name: /fuerza con marcos/i }),
      screen.getByRole('link', { name: /fuerza con inés/i }),
    ])
    const searchCalls = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/matching/search'))
    expect(searchCalls.length).toBeGreaterThan(1)
    expect(searchCalls.every(([, options]) => JSON.parse(String(options?.body)).search_session_id === sessionId)).toBe(true)
  })

  it('moves directly from specialty to format and mode without asking for a goal', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('radio', { name: /danza y movimiento/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    fireEvent.click(screen.getByRole('button', { name: /danza urbana/i }))
    expect(screen.getByRole('heading', { name: /prefieres entrenar solo o en grupo/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /me da igual/i }))
    expect(screen.getByRole('heading', { name: /cómo quieres entrenar/i })).toBeInTheDocument()
    expect(screen.queryByText(/objetivo/i)).not.toBeInTheDocument()
  })

  it('uses the live subcategories for the opening questionnaire', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'martial', name: 'Artes marciales', name_en: 'Martial arts',
        subcategories: ['Jiu-jitsu'], subcategories_en: ['Jiu-jitsu'], subcategory_icons: ['bike'],
        image_url: 'https://example.org/catalogue.jpg', image_hidden: false,
      }],
    } as Response)
    render(<App />)
    await waitFor(() => expect(screen.queryByRole('radio', { name: /running y resistencia/i })).not.toBeInTheDocument())
    expect(document.querySelector('.home-category-photo.is-selected img')).toHaveAttribute('src', 'https://example.org/catalogue.jpg')
    fireEvent.click(screen.getByRole('radio', { name: /artes marciales/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    expect(screen.getByRole('button', { name: /jiu-jitsu/i }).querySelector('.lucide-bike')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /muay thai/i })).not.toBeInTheDocument()
  })

  it('opens the suspension notice on return from Google and clears the error URL', async () => {
    window.history.replaceState({}, '', '/?error=access_denied&error_code=user_banned#error_code=user_banned&error_description=User+is+banned')
    render(<App />)
    const notice = await screen.findByRole('heading', { name: 'Tu cuenta está suspendida' })
    expect(notice).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Contactar con soporte' })).toBeInTheDocument()
    expect(window.location.search + window.location.hash).toBe('')
  })

  it('opens password recovery with an expiry notice when returning from an expired recovery link', async () => {
    window.history.replaceState({}, '', '/?recovery-language=es#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    render(<App />)
    const heading = await screen.findByRole('heading', { name: 'Recupera tu contraseña.' })
    expect(heading).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent(/enlace de recuperación ha caducado/i)
    expect(window.location.search + window.location.hash).toBe('')
  })

  it('opens sign-in with confirmation expiry notice instead of forgot password when returning from an expired signup confirmation link', async () => {
    window.history.replaceState({}, '', '/?auth-flow=signup&signup-language=es#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    render(<App />)
    const heading = await screen.findByRole('heading', { name: 'Inicia sesión.' })
    expect(heading).toHaveFocus()
    expect(screen.queryByRole('heading', { name: 'Recupera tu contraseña.' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/enlace de confirmación ha caducado/i)
    expect(screen.getByRole('button', { name: 'Reenviar correo de confirmación' })).toBeInTheDocument()
    expect(window.location.search + window.location.hash).toBe('')
  })

  it('opens sign-in instead of forgot password for an ambiguous otp_expired callback', async () => {
    window.history.replaceState({}, '', '/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
    render(<App />)
    const heading = await screen.findByRole('heading', { name: 'Inicia sesión.' })
    expect(heading).toHaveFocus()
    expect(screen.queryByRole('heading', { name: 'Recupera tu contraseña.' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/este enlace ha caducado/i)
    expect(window.location.search + window.location.hash).toBe('')
  })

  it('does not force the viewport to the top between questionnaire answers', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    render(<App />)

    fireEvent.click(screen.getByRole('radio', { name: /fitness y fuerza/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    fireEvent.click(screen.getByRole('button', { name: /musculación/i }))

    expect(screen.getByRole('heading', { name: /prefieres entrenar solo o en grupo/i })).toBeInTheDocument()
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('keeps the selected specialty image visible throughout the questionnaire', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('radio', { name: /artes marciales/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))

    const context = screen.getByLabelText(/especialidad elegida: artes marciales/i)
    expect(context.querySelector('img')).toHaveAttribute('src', '/images/categories/martial.webp')
    fireEvent.click(screen.getByRole('button', { name: /muay thai/i }))
    expect(screen.getByText('Muay Thai', { selector: '.question-category-content > p' })).toBeInTheDocument()
  })

  it('accepts a verified Spanish location instead of a fixed city list', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ features: [{ properties: { osm_type: 'N', osm_id: 1, osm_key: 'place', name: 'Granada', state: 'Andalucía', countrycode: 'ES', type: 'city' } }] }),
    } as Response)
    render(<App />)
    fireEvent.click(screen.getByRole('radio', { name: /artes marciales/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    fireEvent.click(screen.getByRole('button', { name: /muay thai/i }))
    fireEvent.click(screen.getByRole('button', { name: /individual/i }))
    fireEvent.click(screen.getByRole('button', { name: /^presencial$/i }))

    const location = screen.getByLabelText(/ciudad, municipio, barrio o código postal/i)
    fireEvent.change(location, { target: { value: 'Granada' } })
    fireEvent.click(await screen.findByRole('option', { name: /granada.*andalucía/i }))
    fireEvent.click(screen.getByRole('button', { name: /continuar con esta ubicación/i }))
    expect(screen.getByRole('heading', { name: /qué presupuesto tienes/i })).toBeInTheDocument()
  })

  it('shows contextual symbols in the questionnaire options', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('radio', { name: /fitness y fuerza/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))
    fireEvent.click(screen.getByRole('button', { name: /musculación/i }))
    expect(screen.getByRole('button', { name: /grupal/i }).querySelector('svg')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /me da igual/i }))

    const online = screen.getByRole('button', { name: /online/i })
    const inPerson = screen.getByRole('button', { name: /presencial/i })
    expect(online.querySelector('svg')).toBeInTheDocument()
    expect(inPerson.querySelector('svg')).toBeInTheDocument()
  })

  it('changes the selected category and photo with the keyboard', () => {
    render(<App />)
    const fitness = screen.getByRole('radio', { name: 'Fitness y fuerza' })
    fireEvent.keyDown(fitness, { key: 'ArrowDown' })

    const martial = screen.getByRole('radio', { name: 'Artes marciales', checked: true })
    expect(martial).toHaveFocus()
    expect(screen.getByRole('heading', { level: 2, name: 'Artes marciales' })).toBeInTheDocument()
    expect(document.querySelector('.home-category-photo.is-selected img')).toHaveAttribute('src', '/images/categories/martial.webp')
    expect(document.querySelector('.home-category-scene')).toHaveStyle('--photo-offset: 16px')

    fireEvent.keyDown(martial, { key: 'ArrowUp' })
    expect(fitness).toHaveFocus()
    expect(document.querySelector('.home-category-scene')).toHaveStyle('--photo-offset: -16px')
  })

  it('rotates after six idle seconds and stops when the user selects a category', () => {
    vi.useFakeTimers()
    render(<App />)
    expect(screen.getByRole('radio', { name: 'Fitness y fuerza', checked: true })).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(6000))
    expect(screen.getByRole('radio', { name: 'Artes marciales', checked: true })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Preparación deportiva' }))
    act(() => vi.advanceTimersByTime(12000))
    expect(screen.getByRole('radio', { name: 'Preparación deportiva', checked: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /avance automático/i })).not.toBeInTheDocument()
  })

  it('uses distinct, meaningful martial arts symbols', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('radio', { name: /artes marciales/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Buscar entrenadores' }))

    const iconClasses = ['Muay Thai', 'Boxeo', 'Karate', 'Kung fu'].map((label) =>
      screen.getByRole('button', { name: new RegExp(label, 'i') }).querySelector('svg')?.getAttribute('class'),
    )
    expect(new Set(iconClasses).size).toBe(4)
    expect(iconClasses.join(' ')).not.toMatch(/shield-check|activity/)
  })

  it('opens the professional portal', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('link', { name: /eres entrenador/i }))
    expect(await screen.findByRole('heading', { name: /gestiona tu perfil profesional/i })).toBeInTheDocument()
  })

  it('opens the real authentication dialog', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /entrar/i }))
    expect(screen.getByRole('dialog', { name: /inicia sesión/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/contraseña/i)).toBeInTheDocument()
  })

  it('does not invent availability or a Friday booking for demo coaches', () => {
    window.history.replaceState({}, '', '/entrenadores/marcos-sanz')
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Marcos Sanz' })).toBeInTheDocument()
    expect(screen.getByText(/no hay huecos publicados para los próximos días/i)).toBeInTheDocument()
    expect(screen.queryByText(/viernes.*19:00/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /reservar clase y pagar/i })).toBeDisabled()
  })

  it('selects up to 3 varied reviews prioritizing distinct ratings and comments', () => {
    const sample: PublicReview[] = [
      { id: 'r1', rating: 5, comment: '', created_at: '2026-08-10T10:00:00Z' },
      { id: 'r2', rating: 5, comment: 'Sesión muy técnica y clara.', created_at: '2026-08-09T10:00:00Z' },
      { id: 'r3', rating: 4, comment: 'Buen ritmo, faltó algo de calentamiento.', created_at: '2026-08-08T10:00:00Z' },
      { id: 'r4', rating: 2, comment: 'Llegó cinco minutos tarde.', created_at: '2026-08-07T10:00:00Z' },
      { id: 'r5', rating: 5, comment: 'Excelente.', created_at: '2026-08-06T10:00:00Z' },
    ]

    const picked = selectVariedReviews(sample, 3)
    expect(picked).toHaveLength(3)
    // Should include highest with comment (r2), lowest (r4), and middle (r3)
    expect(picked.map((r) => r.id)).toEqual(['r2', 'r4', 'r3'])
    // When <= limit, returns all untouched
    expect(selectVariedReviews(sample.slice(0, 2), 3).map((r) => r.id)).toEqual(['r1', 'r2'])
  })
})

it('returns from results to the language question with the selected discipline', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ items: [], relaxed_filter: null }),
  } as Response)
  window.history.pushState({}, '', '/buscar?category=martial&subcategory=Boxeo&mode=Online&language=Francés')
  render(<App />)
  fireEvent.click((await screen.findAllByRole('link', { name: /cambiar búsqueda/i }))[0])
  expect(await screen.findByText('¿En qué idioma prefieres entrenar?')).toBeVisible()
  expect(screen.getByText('Boxeo')).toBeInTheDocument()
  expect(screen.getByLabelText('Idioma de entrenamiento')).toHaveValue('Francés')
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }))
  expect(screen.getByText(/qué presupuesto tienes/i)).toBeVisible()
})

it('keeps the weekly grid compact and opens every simultaneous booking on the day', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-05T10:00:00'))
  const bookings = Array.from({ length: 5 }, (_, i) => ({
    id: 'b' + i, starts_at: '2027-01-05T11:00:00', ends_at: '2027-01-05T12:00:00',
    status: 'confirmed', amount_cents: 3000, coach_services: { name: 'Fuerza ' + i },
  }))
  const select = vi.fn()
  render(<SessionCalendar perspective="coach" bookings={bookings} onSelect={select} />)
  expect(screen.getAllByRole('button', { name: /ver detalles de fuerza/i })).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: /ver las 5 entradas/i }))
  expect(screen.getAllByRole('button', { name: /ver detalles de fuerza/i })).toHaveLength(5)
  fireEvent.click(screen.getByRole('button', { name: /ver detalles de fuerza 4/i }))
  expect(select).toHaveBeenCalledWith(bookings[4])
})

it('allows the coach to agree on a place within 24 hours without reopening rescheduling', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-05T10:00:00'))
  const booking = {
    id: 'today', starts_at: '2027-01-05T11:00:00', ends_at: '2027-01-05T12:00:00', amount_cents: 2000,
    status: 'confirmed', coach_services: { name: 'Fuerza', mode: 'presencial' as const, cover_url: '/fuerza.jpg' },
    private_location: { address_line: 'Calle Mayor 3', locality: 'Madrid' },
  }
  const { rerender } = render(<BookingDetailsDialog booking={booking} perspective="coach" onClose={vi.fn()} />)
  expect(screen.getByText(/Próxima sesión/)).toBeVisible()
  expect(document.querySelector('img.session-cover')).toHaveAttribute('src', '/fuerza.jpg')
  expect(screen.queryByText('Proponer cambio')).toBeNull()
  fireEvent.click(screen.getByText('Editar lugar'))
  expect(screen.getByLabelText('Dirección exacta')).toHaveValue('Calle Mayor 3')
  vi.setSystemTime(new Date('2027-01-05T13:00:00'))
  rerender(<BookingDetailsDialog booking={booking} perspective="coach" onClose={vi.fn()} />)
  expect(screen.getByText(/Sesión pasada/)).toBeVisible()
  expect(screen.queryByText('Guardar lugar')).toBeNull()
})
