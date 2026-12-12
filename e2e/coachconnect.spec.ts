import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('coachconnect-language')) localStorage.setItem('coachconnect-language', 'es')
  })
  await page.goto('/')
})

test('pide iniciar sesión antes de enviar feedback', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  const help = page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name: 'Ayuda' })
  await expect(help).toBeInViewport({ ratio: 1 })
  await help.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Ayuda con CoachConnect' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(help).toBeFocused()
  await help.press('Enter')

  await expect(dialog.getByText('Inicia sesión para comunicar un problema o sugerir una mejora.')).toBeVisible()
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(dialog).toBeHidden()
})

test('conserva el cuestionario y los resultados al recargar', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeVisible()
  await page.getByRole('radio', { name: /fitness (?:&|y) fuerza/i }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await page.getByRole('button', { name: /musculación/i }).click()
  await page.getByRole('button', { name: 'Individual', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: /cómo quieres entrenar/i })).toBeVisible()
  await page.getByRole('button', { name: /online/i }).click()
  await page.getByRole('button', { name: /flexible/i }).click()
  await page.getByRole('button', { name: /me da igual/i }).click()

  await expect(page).toHaveURL(/\/buscar\?/)
  await expect(page).not.toHaveURL(/(?:goal|availability|priority)=/)
  await expect(page.getByRole('heading', { name: 'Musculación', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Ordenar' }).selectOption('price')
  const resultsUrl = page.url()
  await page.reload()
  await expect(page).toHaveURL(resultsUrl)
  await expect(page.getByRole('heading', { name: 'Musculación', exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Ordenar' })).toHaveValue('price')
})

test('abre el entrenamiento del resultado con su precio y agenda', async ({ page }) => {
  const coachId = 'c829a70b-80f8-44c8-be4a-9b82f89dba83'
  const first = { id: 'fuerza', name: 'Fuerza inicial', price_cents: 2000, mode: 'online', duration_minutes: 45, package_size: 1, active: true }
  const boxing = { ...first, id: 'boxeo', name: 'Boxeo para principiantes', price_cents: 3500, mode: 'presencial', duration_minutes: 60, categories: { name_es: 'Boxeo', slug: 'boxeo' } }
  const pack = { ...boxing, id: 'bono', name: 'Boxeo por tu cuenta', package_size: 4, price_cents: 12000, offer_type: 'flex_pack' }
  const plan = { ...boxing, id: 'plan', name: 'Boxeo con seguimiento', package_size: 2, price_cents: 6000, offer_type: 'recurring_plan', recurring_schedule_mode: 'flexible' }
  let releaseProfile!: () => void
  const pendingProfile = new Promise<void>((resolve) => { releaseProfile = resolve })
  await page.route('**/api/v1/matching/search', (route) => route.fulfill({ json: {
    items: [{
      id: coachId, name: 'Marta Ruiz', specialty: 'Entrenadora', category: 'martial', mode: 'presencial', city: 'Madrid',
      rating: 4.9, reviews: 18, verified: true, price_from: 35, languages: ['es'], specialties: ['Boxeo'], match_reasons: [],
      training: { ...boxing, discipline: 'Boxeo', icon_key: 'boxing', offer_type: 'single' },
    }],
    relaxed_filter: null,
  } }))
  await page.route(`**/api/v1/coaches/${coachId}`, async (route) => {
    await pendingProfile
    await route.fulfill({ json: {
      user_id: coachId, headline: 'Entrenadora', city: 'Madrid', mode: 'hibrido',
      verification_status: 'verified', rating: 4.9, review_count: 18, profiles: { display_name: 'Marta Ruiz' },
      coach_services: [first, boxing, pack, plan], presentation_video_url: '/video-de-prueba.mp4',
    } })
  })
  await page.route(`**/api/v1/coaches/${coachId}/reviews`, (route) => route.fulfill({ json: { items: [] } }))
  const requestedSlots: string[] = []
  await page.route(`**/api/v1/coaches/${coachId}/slots?*`, (route) => {
    const serviceId = new URL(route.request().url()).searchParams.get('service_id') || ''
    requestedSlots.push(serviceId)
    const items = serviceId === 'plan' ? [
      { starts_at: '2026-12-14T10:00:00Z', ends_at: '2026-12-14T11:00:00Z' },
      { starts_at: '2026-12-14T12:00:00Z', ends_at: '2026-12-14T13:00:00Z' },
    ] : []
    return route.fulfill({ json: { items } })
  })

  await page.goto('/buscar?category=martial&subcategory=Boxeo&mode=Presencial')
  await expect(page).toHaveURL(/[?&]sid=[a-f0-9]{32}/)
  const searchUrl = new URL(page.url())
  const resultsPath = searchUrl.pathname + searchUrl.search
  const result = page.getByRole('link', { name: /boxeo para principiantes/i })
  await expect(result).toContainText('Marta Ruiz')
  await expect(result).toContainText('Clase individual')
  await expect(result).toContainText(/35\s*€/i)
  await expect(result.locator('.lucide-boxing-glove')).toHaveCount(1)
  await result.press('Enter')

  try {
    await expect(page.getByRole('heading', { level: 1, name: boxing.name })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Reserva' })).toContainText(/35\s*€/i)
    await expect(page.getByRole('button', { name: 'Reservar clase y pagar' })).toBeDisabled()
    await expect.poll(() => requestedSlots).toEqual(['boxeo'])
  } finally {
    releaseProfile()
  }
  await expect(page.getByRole('heading', { name: 'Reseñas del entrenador' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Vídeo de presentación' })).toBeVisible()
  await expect(page.getByRole('button', { name: /fuerza inicial/i })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Volver a resultados' })).toHaveAttribute('href', resultsPath)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)

  await page.getByRole('button', { name: /fuerza inicial/i }).click()
  await expect(page.getByRole('heading', { level: 1, name: first.name })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Reserva' })).toContainText(/20\s*€/i)
  await expect.poll(() => requestedSlots).toEqual(['boxeo', 'fuerza'])

  const packOption = page.getByRole('button', { name: /boxeo por tu cuenta/i })
  await expect(packOption).toContainText('Bono de 4 sesiones')
  await packOption.click()
  const booking = page.getByRole('complementary', { name: 'Reserva' })
  await expect(booking).toContainText(/reserva cada clase después de comprar el bono/i)
  await expect(booking.getByRole('button', { name: 'Comprar bono de 4' })).toBeEnabled()
  await expect(booking.getByText('Horarios disponibles')).toHaveCount(0)

  const planOption = page.getByRole('button', { name: /boxeo con seguimiento/i })
  await expect(planOption).toContainText('Plan de 2 sesiones')
  await planOption.click()
  await expect(booking).toContainText(/elige todas las fechas al reservar/i)
  await expect.poll(() => requestedSlots).toEqual(['boxeo', 'fuerza', 'plan'])
  const reservePlan = booking.getByRole('button', { name: 'Reservar plan y pagar' })
  const times = booking.getByRole('group', { name: 'Horas disponibles' }).getByRole('button')
  await expect(reservePlan).toBeDisabled()
  await times.nth(0).click()
  await expect(booking.getByRole('status')).toContainText('1 de 2 sesiones')
  await times.nth(1).click()
  await expect(reservePlan).toBeEnabled()
  await page.reload()
  await expect(booking.getByRole('status')).toContainText('2 de 2 sesiones')
  await expect(reservePlan).toBeEnabled()
  await expect(page.getByRole('link', { name: 'Volver a resultados' })).toHaveAttribute('href', resultsPath)
})

test('cambia el idioma desde la cabecera y lo conserva al navegar y recargar', async ({ page }) => {
  const header = page.getByRole('banner')
  const language = header.getByRole('combobox', { name: /^(Idioma|Language)$/ })
  await expect(language).toBeInViewport({ ratio: 1 })
  await expect(language).toHaveValue('es')
  await expect(language.locator('option')).toHaveText(['Español', 'English'])
  await language.press('ArrowDown')
  await expect(language).toHaveValue('en')
  await expect(page.getByRole('heading', { name: 'What do you want to train?' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Fitness & strength', checked: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Find coaches' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  await page.evaluate(() => window.scrollTo({ top: 240, behavior: 'instant' }))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await expect(language).toBeInViewport({ ratio: 1 })

  const coachLink = header.getByRole('link', { name: /^(Are you a coach\?|Coaches)$/ })
  await expect(coachLink).toBeInViewport({ ratio: 1 })
  await coachLink.click()
  await expect(page).toHaveURL(/\/profesional$/)
  await expect(coachLink).toHaveAttribute('aria-current', 'page')
  await expect(language).toHaveValue('en')
  const appearance = header.getByRole('combobox', { name: 'Appearance' })
  await appearance.selectOption('dark')
  await expect(header).toHaveCSS('color-scheme', 'dark')
  await expect(coachLink).toBeInViewport({ ratio: 1 })
  await appearance.selectOption('light')
  await expect(header).toHaveCSS('color-scheme', 'light')
  await page.reload()
  await expect(language).toHaveValue('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await header.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByRole('button', { name: /continue with apple/i })).toBeVisible()
})

test('muestra la portada en español mientras carga el catálogo al recargar', async ({ page }) => {
  let releaseCatalog!: () => void
  const pendingCatalog = new Promise<void>((resolve) => { releaseCatalog = resolve })
  await page.route('**/api/v1/categories', async (route) => {
    await pendingCatalog
    await route.fulfill({ json: [{
      id: 'outdoor', name: 'Entrenamiento exterior', name_en: 'Outdoor training',
      subcategories: ['Entrenamiento en parque', 'Entreno en grupo'], subcategories_en: ['Park training', 'Group training'],
    }] })
  })
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const heading = document.querySelector('#home-category-question')
      if (!heading) return
      document.documentElement.dataset.firstHomeHeading = heading.textContent ?? ''
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  try {
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-first-home-heading', '¿Qué quieres entrenar?')
    await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    await page.getByRole('radio', { name: 'Entrenamiento exterior' }).click()
    await expect(page.getByText('Entrenamiento en parque · Entreno en grupo', { exact: true })).toBeVisible()
  } finally {
    releaseCatalog()
  }
  await expect(page.getByRole('heading', { name: 'Entrenamiento exterior' })).toBeVisible()
})

test('mantiene visible el contenido crítico sin overflow horizontal', async ({ page }) => {
  const header = page.getByRole('banner')
  await expect(header).toHaveCSS('background-image', /rgba\(7, 8, 7, 0\) 100%\)$/)
  await expect(header).toHaveCSS('backdrop-filter', 'none')
  await expect(page.getByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Buscar entrenadores' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
})

test('permite cambiar de disciplina con el teclado', async ({ page }) => {
  const fitness = page.getByRole('radio', { name: 'Fitness y fuerza' })
  await fitness.press('ArrowDown')
  await expect(page.getByRole('radio', { name: 'Artes marciales', checked: true })).toBeFocused()
  await expect(page.getByRole('heading', { level: 2, name: 'Artes marciales' })).toBeVisible()
  await expect(page.locator('.home-category-photo.is-selected img')).toHaveAttribute('src', '/images/categories/martial.webp')
})

test('omite objetivos y acepta cualquier ubicación', async ({ page }) => {
  await page.route('https://photon.komoot.io/api/**', async (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ features: [{ properties: { osm_type: 'N', osm_id: 1, osm_key: 'place', name: 'Granada', state: 'Andalucía', countrycode: 'ES', type: 'city' } }] }),
  }))
  await page.getByRole('radio', { name: /artes marciales/i }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await expect(page.getByLabel(/especialidad elegida: artes marciales/i).locator('img')).toHaveAttribute('src', '/images/categories/martial.webp')
  await page.getByRole('button', { name: /muay thai/i }).click()
  await page.getByRole('button', { name: 'Individual', exact: true }).click()
  await expect(page.getByRole('heading', { name: /cómo quieres entrenar/i })).toBeVisible()
  await page.getByRole('button', { name: /^presencial$/i }).click()
  await page.getByLabel(/ciudad, municipio, barrio o código postal/i).fill('Granada')
  await page.getByRole('option', { name: /granada.*andalucía/i }).click()
  await page.getByRole('button', { name: /continuar con esta ubicación/i }).click()
  await expect(page.getByRole('heading', { name: /qué presupuesto tienes/i })).toBeVisible()
})

test('omite la ubicación cuando la modalidad es online', async ({ page }) => {
  await page.getByRole('radio', { name: /danza y movimiento/i }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await page.getByRole('button', { name: /danza urbana/i }).click()
  await page.getByRole('button', { name: 'Individual', exact: true }).click()
  await page.getByRole('button', { name: /^online$/i }).click()
  await expect(page.getByRole('heading', { name: /qué presupuesto tienes/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /dónde quieres entrenar/i })).toHaveCount(0)
})

test('muestra las ocho categorías y una foto activa', async ({ page }) => {
  await expect(page.getByRole('radio')).toHaveCount(8)
  const photo = page.locator('.home-category-photo.is-selected img')
  await expect(photo).toHaveAttribute('src', '/images/categories/fitness.webp')
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
})

test('muestra un perfil público veraz y responsive', async ({ page }) => {
  await page.goto('/entrenadores/ines-martin')

  await expect(page.getByRole('banner').getByRole('link', { name: /eres entrenador|^entrenadores$/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Inés Martín' })).toBeVisible()
  await expect(page.getByText(/4,9 de 5 en 42 reseñas/i)).toBeVisible()
  await expect(page.getByText(/explica con claridad, escucha/i)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
})

test('la fila móvil permite elegir una disciplina fuera de la vista', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile-'), 'La fila se desplaza en móvil')
  const wellbeing = page.getByRole('radio', { name: 'Bienestar aplicado' })
  await wellbeing.tap()

  await expect(wellbeing).toHaveAttribute('aria-checked', 'true')
  await expect(wellbeing).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('heading', { level: 2, name: 'Bienestar aplicado' })).toBeVisible()
})

test('deslizar horizontalmente en el escenario móvil cambia de disciplina', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile-'), 'El gesto táctil se prueba en móvil')
  const stage = page.locator('.home-category-stage')
  await stage.evaluate((element) => {
    const createTouch = (x: number, y: number) => new Touch({ identifier: 1, target: element, clientX: x, clientY: y })
    element.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [createTouch(280, 420)] }))
    element.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [createTouch(170, 424)] }))
    element.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] }))
  })

  await expect(page.getByRole('radio', { name: 'Artes marciales', checked: true })).toBeInViewport()
  await expect(page.getByRole('heading', { level: 2, name: 'Artes marciales' })).toBeVisible()
})

test('mantiene la posición móvil al avanzar entre preguntas', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile-'), 'El problema solo afecta al flujo móvil')
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 568 })
  await page.getByRole('radio', { name: /fitness y fuerza/i }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()

  const lastOption = page.getByRole('button', { name: /calistenia/i })
  await lastOption.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await lastOption.click()

  await expect(page.getByRole('heading', { name: /prefieres entrenar solo/i })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
})

test('respeta movimiento reducido y ampliación de texto', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()

  const photo = page.locator('.home-category-photo.is-selected')
  await expect(photo).toHaveCSS('animation-name', 'none')
  await expect(page.locator('.home-particle-canvas')).toHaveCount(0)

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%'
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await expect(page.getByRole('combobox', { name: 'Idioma' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Buscar entrenadores' })).toBeVisible()
})

const featuredCoach = {
  coach_id: 'c829a70b-80f8-44c8-be4a-9b82f89dba83', name: 'Marta Ruiz', avatar_url: '/images/coaches/ines-martin.webp',
  kind: 'featured', mode: 'presencial', city: 'Madrid', service_id: 'boxeo', service_name: 'Boxeo técnico', discipline: 'martial',
}

test('muestra los escaparates bajo el selector y enlaza el perfil general con su origen', async ({ page }) => {
  const events: string[] = []
  await page.route('**/api/v1/home/showcases?*', route => route.fulfill({ json: { items: [
    featuredCoach, { ...featuredCoach, kind: 'rising', coach_id: 'a829a70b-80f8-44c8-be4a-9b82f89dba83',
      name: 'Leo Martín', avatar_url: '/images/coaches/marcos-sanz.webp', mode: 'online', service_name: 'Iniciación al boxeo' },
  ] } }))
  await page.route('**/api/v1/home/showcases/events', route => {
    events.push(route.request().postDataJSON().event)
    return route.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/v1/coaches/c829a70b-80f8-44c8-be4a-9b82f89dba83', route => route.fulfill({ json: {
    user_id: featuredCoach.coach_id, headline: 'Entrenadora', verification_status: 'verified',
    profiles: { display_name: featuredCoach.name }, coach_services: [],
  } }))
  await page.reload()
  await expect(page.getByRole('button', { name: 'Buscar entrenadores' })).toBeVisible()
  const group = page.getByRole('region', { name: 'Entrenadores destacados' })
  const coachLink = group.getByRole('link', { name: /Marta Ruiz/ })
  await coachLink.scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { name: 'Nuevas promesas' })).toBeVisible()
  await expect.poll(() => events.includes('impression')).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await coachLink.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/entrenadores\/c829a70b[^?]*\?source=home_featured&session=/)
  await expect.poll(() => events.includes('profile_click')).toBe(true)
  await page.getByRole('link', { name: 'Volver al inicio' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Buscar entrenadores' })).toBeVisible()
})

test('mantiene accesible el escaparate si no hay perfiles elegibles', async ({ page }) => {
  await page.route('**/api/v1/home/showcases?*', route => route.fulfill({ json: { items: [] } }))
  await page.reload()
  const showcase = page.getByRole('region', { name: 'Entrenadores destacados' })
  await expect(showcase.getByRole('status')).toHaveText('Aún no hay perfiles para mostrar.')
  await expect(showcase.getByRole('link')).toHaveCount(0)
  const cue = page.getByRole('link', { name: 'Entrenadores destacados' })
  await expect(cue).toBeInViewport()
  await cue.press('Enter')
  await expect(page).toHaveURL(/#home-featured$/)
  await expect(showcase.getByRole('heading')).toBeInViewport()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await expect(page.locator('.question-screen')).toBeVisible()
})

test('coloca destacados y nuevas promesas en columnas separadas y respeta el movimiento reducido', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      if (this.classList.contains('showcase-card')) this.setAttribute('data-entry-animated', '')
      return animate.apply(this, args)
    }
  })
  await page.route('**/api/v1/home/showcases?*', route => route.fulfill({ json: {
    items: Array.from({ length: 10 }, (_, index) => ({
      ...featuredCoach, coach_id: 'coach-' + index, name: 'Entrenador ' + (index + 1),
      kind: index < 5 ? 'featured' : 'rising',
    })),
  } }))
  await page.reload()
  const showcase = page.locator('#home-featured')
  const featured = page.getByRole('region', { name: 'Entrenadores destacados' }).getByRole('link')
  const rising = page.getByRole('region', { name: 'Nuevas promesas' }).getByRole('link')
  await expect(featured).toHaveCount(5)
  await expect(rising).toHaveCount(5)
  const first = await featured.first().boundingBox()
  const second = await rising.first().boundingBox()
  const nextFeatured = await featured.nth(1).boundingBox()
  expect(first).not.toBeNull()
  expect(second).not.toBeNull()
  expect(nextFeatured!.x).toBe(first!.x)
  expect(nextFeatured!.y).toBeGreaterThan(first!.y)
  if (page.viewportSize()!.width >= 760) {
    expect(second!.y).toBe(first!.y)
    expect(second!.x).toBeGreaterThan(first!.x)
  } else {
    expect(second!.x).toBe(first!.x)
    expect(second!.y).toBeGreaterThan(first!.y)
  }
  await featured.first().evaluate(card => {
    window.scrollBy({ top: card.getBoundingClientRect().top - window.innerHeight + 48, behavior: 'instant' })
  })
  await expect(featured.first()).toHaveAttribute('data-entry-animated', '')
  await expect(rising.last()).not.toHaveAttribute('data-entry-animated', '')
  await rising.last().scrollIntoViewIfNeeded()
  await expect(rising.last()).toHaveAttribute('data-entry-animated', '')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await featured.first().focus()
  await expect(featured.first()).toBeFocused()
  await rising.last().scrollIntoViewIfNeeded()
  await expect(rising.last()).toBeInViewport()
  await expect(rising.last()).toHaveCSS('opacity', '1')
  await expect(showcase.locator('[data-entry-animated]')).toHaveCount(0)
})

test('la rueda recorre las especialidades sobre la foto y baja al escaparate tras la última', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1280', 'Se prueba con ratón de escritorio')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/v1/home/showcases?*', route => route.fulfill({ json: { items: [featuredCoach] } }))
  await page.route('**/api/v1/home/showcases/events', route => route.fulfill({ json: { ok: true } }))
  await page.reload()
  const scene = page.locator('.home-category-scene')
  const categories = page.getByRole('radiogroup', { name: '¿Qué quieres entrenar?' }).getByRole('radio')
  const coach = page.getByRole('link', { name: /Marta Ruiz/ })
  await expect(coach).toBeAttached()
  await expect(categories).toHaveCount(8)
  await expect(categories.first()).toHaveAttribute('aria-checked', 'true')
  await page.mouse.move(640, 400)
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

  for (let index = 1; index < await categories.count(); index++) {
    await page.mouse.wheel(0, 100)
    await expect(categories.nth(index)).toHaveAttribute('aria-checked', 'true')
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    // Let the wheel gesture end before starting the next one.
    await page.waitForTimeout(280)
  }
  await expect(scene).toHaveCSS('--photo-offset', '16px')

  await expect(coach).not.toBeInViewport()
  await page.mouse.wheel(0, 500)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20)
  await expect(page.getByRole('heading', { name: 'Entrenadores destacados' })).toBeInViewport()
  await expect(coach).toBeInViewport()
  await page.mouse.wheel(0, -500)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(categories.last()).toHaveAttribute('aria-checked', 'true')
})

test('avanza por inactividad y se detiene al volver al selector', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1280', 'Se prueba un ciclo con un reloj controlado')
  await page.clock.install()
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Fitness y fuerza', checked: true })).toBeVisible()

  await page.clock.fastForward(6100)
  await expect(page.getByRole('radio', { name: 'Artes marciales', checked: true })).toBeVisible()
  await page.getByRole('radio', { name: 'Running y resistencia' }).focus()
  await page.clock.fastForward(12000)
  await expect(page.getByRole('radio', { name: 'Artes marciales', checked: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /avance automático/i })).toHaveCount(0)
})

test('busca por calle en Málaga sin incluir la dirección en la URL', async ({ page }) => {
  await page.route('https://photon.komoot.io/api/**', route => route.fulfill({ status: 403 }))
  await page.route('https://www.cartociudad.es/geocoder/api/geocoder/candidates?*', route => route.fulfill({ json: [
    { id: '290670002872', type: 'callejero', address: 'CALLE MARQUES DE LARIOS, Málaga', muni: 'Málaga' },
  ] }))
  await page.route('https://www.cartociudad.es/geocoder/api/geocoder/find?*', route => route.fulfill({ json: { lat: 36.719409, lng: -4.421556 } }))
  await page.route('**/api/v1/matching/search', route => route.fulfill({ json: { items: [] } }))
  await page.getByRole('radio', { name: /artes marciales/i }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await page.getByRole('button', { name: /muay thai/i }).click()
  await page.getByRole('button', { name: 'Individual', exact: true }).click()
  await page.getByRole('button', { name: 'Presencial', exact: true }).click()
  await page.getByLabel(/calle, ciudad/i).fill('Calle Larios Málaga')
  await page.getByRole('option', { name: /LARIOS.*Málaga/ }).click()
  await page.getByRole('button', { name: /continuar con esta ubicación/i }).click()
  await page.getByRole('button', { name: /flexible/i }).click()
  const matching = page.waitForRequest(request => request.url().endsWith('/matching/search') && request.method() === 'POST')
  await page.getByRole('button', { name: /español/i }).last().click()
  expect((await matching).postDataJSON()).toMatchObject({ city: 'Málaga', near: { latitude: 36.719, longitude: -4.422 } })
  expect(page.url()).not.toMatch(/larios|36.719/i)
})
