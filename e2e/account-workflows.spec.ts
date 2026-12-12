import { expect, test, type Page } from '@playwright/test'

// Run with the isolated auth fixture. Never use a real session for write tests.
const user = { id: 'consumer', email: 'ana@example.org', display_name: 'Ana Ruiz', role: 'consumer', admin_enabled: true }
const coach = { id: 'coach', display_name: 'María López', role: 'coach' }

test.beforeEach(async ({ page }) => {
  test.skip(process.env.VITE_SUPABASE_URL !== 'https://fixture.invalid', 'Requires isolated Supabase fixture')
  await page.addInitScript(user => {
    localStorage.setItem('coachconnect-language', 'es')
    localStorage.setItem('sb-fixture-auth-token', JSON.stringify({
      access_token: 'fixture', refresh_token: 'fixture', expires_at: Date.now() / 1000 + 3600, user,
    }))
  }, user)
  await page.route('https://fixture.invalid/**', route => route.fulfill({ json: { state: 'ready', required: false } }))
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ json: path.endsWith('/me') ? user : path.endsWith('/feedback/pending') ? { items: [] } : [] })
  })
})

async function fits(page: Page, selector: string) {
  const panel = page.locator(selector).first()
  await expect(panel).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1)).toBe(true)
}

test('la agenda cabe en pantalla y separa sesiones simultáneas e historial', async ({ page }) => {
  const starts = new Date(Date.now() + 120000)
  const booking = {
    starts_at: starts.toISOString(), ends_at: new Date(+starts + 3600000).toISOString(),
    status: 'confirmed', amount_cents: 1500, coach_profiles: { profiles: coach },
  }
  await page.route('**/api/v1/bookings?perspective=consumer', route => route.fulfill({ json: [
    { ...booking, id: 'a', coach_services: { name: 'Fuerza' } },
    { ...booking, id: 'b', coach_services: { name: 'Yoga' } },
    { ...booking, id: 'c', status: 'cancelled', coach_services: { name: 'Pilates' } },
  ] }))
  await page.goto('/reservas')
  await fits(page, '.session-agenda')
  await fits(page, '.agenda-grid')
  await fits(page, '.booking-list')
  await expect(page.locator('.agenda-events button:visible')).toHaveCount(3)
  await expect(page.locator('.booking-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Mes', exact: true }).click()
  await fits(page, '.agenda-month')
  await page.getByRole('button', { name: /3 sesiones/ }).click()
  await expect(page.locator('.agenda-day .agenda-events button')).toHaveCount(3)
  await page.getByRole('button', { name: /Historial \(1\)/ }).click()
  await expect(page.locator('.booking-row')).toHaveCount(1)
  await expect(page.locator('.booking-row')).toContainText('Pilates')
})

test('permite escribir durante el envío y reintentar sin perder el borrador', async ({ page }) => {
  await page.route('**/api/v1/conversations', route => route.fulfill({ json: [
    { id: 'chat', consumer_id: user.id, coach_id: coach.id, coach, consumer: user },
  ] }))
  let release!: () => void
  const pause = new Promise<void>(resolve => { release = resolve })
  const ids: string[] = []
  await page.route('**/api/v1/conversations/chat/messages', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] })
    const { client_id, body } = route.request().postDataJSON()
    ids.push(client_id)
    if (ids.length === 1) await pause
    if (ids.length === 1) return route.fulfill({ status: 503, json: { detail: 'Sin conexión' } })
    return route.fulfill({ json: { id: client_id, body, sender_id: user.id, conversation_id: 'chat', created_at: new Date().toISOString() } })
  })
  await page.goto('/mensajes')
  await expect(page.getByRole('link', { name: /María López.*Ver perfil/ })).toHaveAttribute('href', '/entrenadores/coach')
  const composer = page.getByRole('textbox', { name: 'Mensaje', exact: true })
  await composer.fill('Hola')
  await composer.press('Enter')
  await expect(page.getByRole('img', { name: 'Enviando…' }).locator('svg')).toBeVisible()
  await composer.fill('Otra pregunta')
  release()
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('img', { name: 'Enviado' })).toBeVisible()
  await expect(composer).toHaveValue('Otra pregunta')
  expect(ids).toEqual([expect.any(String), ids[0]])
  await fits(page, '.inbox')
})

test('resuelve, archiva y recupera una denuncia sin perder la nota', async ({ page }) => {
  const report = { id: 'case', reason: 'Spam', status: 'open', reporter: user, reported_user: coach, resolution_note: 'Privada', created_at: new Date().toISOString() }
  await page.route('**/api/v1/admin/reports', route => route.fulfill({ json: [report] }))
  await page.route('**/api/v1/admin/reports/case', route => {
    const { status, resolution_note } = route.request().postDataJSON()
    expect(resolution_note).toBeUndefined()
    const saved = status === 'archived' ? { archived_at: new Date().toISOString() }
      : status === 'restore' ? { archived_at: null } : { status }
    Object.assign(report, saved)
    return route.fulfill({ json: saved })
  })
  await page.goto('/admin?tab=moderation')
  await page.getByRole('button', { name: 'Marcar en revisión' }).click()
  await expect(page.locator('.report-status')).toHaveText('En revisión')
  await page.getByRole('button', { name: 'Resolver caso' }).click()
  await expect(page.locator('.moderation-report')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.report-filter select')).toHaveValue('active')
  await page.locator('.report-filter select').selectOption('resolved')
  await page.getByRole('button', { name: 'Archivar', exact: true }).click()
  await expect(page.locator('.moderation-report')).toHaveCount(0)
  await page.locator('.report-filter select').selectOption('archived')
  await expect(page.getByLabel('Nota interna')).toHaveValue('Privada')
  await fits(page, '.report-queue')
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(page.locator('.moderation-report')).toHaveCount(0)
  await page.locator('.report-filter select').selectOption('resolved')
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click()
  await page.locator('.report-filter select').selectOption('reviewing')
  await page.getByRole('button', { name: 'Descartar', exact: true }).click()
  await page.locator('.report-filter select').selectOption('dismissed')
  await expect(page.locator('.report-status')).toHaveText('Descartada')
  await page.route('**/api/v1/me/incidents', route => route.fulfill({ json: {
    reports: [{ id: report.id, reason: report.reason, created_at: report.created_at, status: report.status }], session_incidents: [],
  } }))
  await page.goto('/cuenta?tab=incidencias')
  await expect(page.getByText('Desestimada')).toBeVisible()
  await expect(page.getByText('Privada')).toHaveCount(0)
})

test('publica una respuesta y muestra el historial de la cuenta', async ({ page }) => {
  const item = { id: 1, kind: 'problem', status: 'new', author_id: user.id, author: user, contact_email: user.email,
    message: 'No carga el mapa', created_at: new Date().toISOString(), reply: '' }
  await page.route('**/api/v1/admin/product-feedback?*', route => route.fulfill({ json: { items: [item], cooldown_minutes: 60 } }))
  await page.route('**/api/v1/admin/product-feedback/1/reply', route => {
    item.reply = route.request().postDataJSON().reply
    return route.fulfill({ json: { reply: item.reply } })
  })
  await page.route('**/api/v1/me/feedback', route => route.fulfill({ json: { reviews: [], product_feedback: [item] } }))
  await page.route('**/api/v1/admin/feedback-settings', route => {
    expect(route.request().postDataJSON()).toEqual({ cooldown_minutes: 30 })
    return route.fulfill({ json: { cooldown_minutes: 30 } })
  })
  await page.goto('/admin?tab=feedback')
  await page.getByText('Tiempo entre envíos por cuenta · 60 min').click()
  await page.getByLabel('Minutos de espera').fill('30')
  await page.locator('.feedback-limit').getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Tiempo entre envíos por cuenta · 30 min')).toBeVisible()
  await page.getByText('Responder', { exact: true }).click()
  await page.getByLabel('Respuesta para Ana Ruiz').fill('Ya se puede abrir.')
  await page.getByRole('button', { name: 'Enviar respuesta' }).click()
  await expect(page.getByText('Respuesta enviada')).toBeVisible()
  await fits(page, '.feedback-inbox')
  await page.goto('/cuenta?tab=feedback')
  await expect(page.locator('.feedback-response')).toContainText('Ya se puede abrir.')
  await page.getByRole('button', { name: 'Enviar sugerencia o problema' }).click()
  await page.route('**/api/v1/product-feedback', route => route.fulfill({ status: 429, json: { detail: 'Podrás enviar otro mensaje en 8 minutos.' } }))
  const dialog = page.getByRole('dialog', { name: 'Ayuda con CoachConnect' })
  await dialog.getByLabel('Mensaje', { exact: true }).fill('Sigo sin verlo')
  await dialog.getByRole('button', { name: 'Enviar mensaje' }).click()
  await expect(dialog.getByRole('alert')).toContainText('8 minutos')
  await expect(dialog.getByLabel('Mensaje', { exact: true })).toHaveValue('Sigo sin verlo')
})

test('marca como vistos solo los mensajes que se han mostrado y permite abrir la ficha del cliente', async ({ page }) => {
  const receipts: { read: boolean; message_ids: string[] }[] = []
  await page.route('**/api/v1/conversations', route => route.fulfill({ json: [
    { id: 'chat', consumer_id: coach.id, coach_id: user.id, consumer: coach, coach: user },
  ] }))
  await page.route('**/api/v1/conversations/chat/messages', route => route.fulfill({ json:
    Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i, created_at: new Date().toISOString(), conversation_id: 'chat', sender_id: coach.id, body: 'Mensaje ' + i })),
  }))
  await page.route('**/api/v1/conversations/chat/read', route => {
    receipts.push(route.request().postDataJSON())
    return route.fulfill({ json: { received: true } })
  })
  await page.route('**/api/v1/clients/coach/operational-profile', route => route.fulfill({ status: 403, json: { detail: 'Sin reserva activa' } }))
  await page.goto('/mensajes')
  await page.getByRole('textbox', { name: 'Mensaje', exact: true }).focus()
  await page.locator('.message').last().scrollIntoViewIfNeeded()
  await expect.poll(() => receipts.some(item => item.read && item.message_ids.includes('m39'))).toBe(true)
  expect(receipts.some(item => item.read && item.message_ids.includes('m0'))).toBe(false)
  await expect.poll(() => receipts.some(item => !item.read && item.message_ids.includes('m0'))).toBe(true)
  await page.locator('button.chat-identity').click()
  await expect(page.getByRole('dialog')).toContainText('María López')
  await expect(page.getByRole('dialog')).toContainText('Sin reserva activa')
})

test('pliega cada historial por separado y muestra la ayuda en gris oscuro', async ({ page }) => {
  const rows = Array.from({ length: 5 }, (_, id) => ({
    id: String(id), created_at: '2026-12-01T10:00:00Z', rating: 4, subject_name: 'María',
    status: 'open', kind: 'problem', reason: 'Aviso ' + id, message: 'Mensaje ' + id,
    service_name: 'Yoga', counterparty_name: 'Ana', outcome: 'technical_failure',
  }))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.route('**/api/v1/me/feedback', route => route.fulfill({ json: { reviews: rows, product_feedback: rows } }))
  await page.route('**/api/v1/me/incidents', route => route.fulfill({ json: { reports: rows, session_incidents: rows } }))
  for (const tab of ['feedback', 'incidencias']) {
    await page.goto('/cuenta?tab=' + tab)
    const lists = page.locator('.account-record-section')
    await expect(lists).toHaveCount(2)
    for (const index of [0, 1]) {
      const current = lists.nth(index)
      await expect(current.locator('article')).toHaveCount(3)
      await current.locator('.recent-list-toggle').click()
      await expect(current.locator('article')).toHaveCount(5)
      await expect(lists.nth(1 - index).locator('article')).toHaveCount(3)
      await current.getByRole('button', { name: 'Mostrar menos' }).click()
      await expect(current.locator('article')).toHaveCount(3)
    }
    if (tab === 'feedback') {
      await page.getByRole('button', { name: 'Enviar sugerencia o problema' }).click()
      await fits(page, '.help-dialog')
      await expect(page.locator('.help-dialog')).toHaveCSS('background-color', 'rgb(28, 28, 30)')
      await page.keyboard.press('Escape')
    }
  }
})

test('permite consultar el feedback anterior y conserva las respuestas a medio escribir', async ({ page }) => {
  const items = Array.from({ length: 6 }, (_, index) => ({
    id: 6 - index, created_at: '2026-12-01T10:00:00Z', author: user, author_id: user.id,
    status: 'new', kind: 'suggestion', message: 'Comentario ' + index,
  }))
  await page.route('**/api/v1/admin/product-feedback?*', route => {
    const older = new URL(route.request().url()).searchParams.has('before')
    return route.fulfill({ json: { items: older ? items.slice(4) : items.slice(0, 4), next_before: older ? null : 3, cooldown_minutes: 60 } })
  })
  await page.goto('/admin?tab=feedback')
  const rows = page.locator('.feedback-inbox-item')
  await expect(rows).toHaveCount(3)
  await page.getByRole('button', { name: /Ver todos los mensajes/ }).click()
  await expect(rows).toHaveCount(6)
  await rows.last().getByText('Responder', { exact: true }).click()
  await rows.last().getByRole('textbox').fill('Estamos revisando la sugerencia.')
  await page.getByRole('button', { name: 'Mostrar menos' }).click()
  await expect(rows).toHaveCount(3)
  await page.getByRole('button', { name: /Ver todos los mensajes/ }).click()
  await rows.last().getByText('Responder', { exact: true }).click()
  await expect(rows.last().getByRole('textbox')).toHaveValue('Estamos revisando la sugerencia.')
})

test('muestra la medida en curso y el historial de la persona denunciada', async ({ page }) => {
  const report = { id: 'case', reason: 'Spam', status: 'open', reporter: user, reported_user: coach, reported_user_id: coach.id, created_at: new Date().toISOString() }
  const measure = { id: 'measure', user_id: coach.id, profile: coach, kind: 'messaging', reason: 'Spam', expires_at: '2099-12-13T10:00:00Z' }
  const reports = [report, { ...report, id: 'old', reason: 'Caso anterior', status: 'dismissed', archived_at: report.created_at,
    sanctions: [{ ...measure, id: 'old-measure', revoked_at: report.created_at }] },
    { ...report, id: 'other', reported_user_id: 'other', reason: 'Otro usuario', status: 'resolved' }]
  await page.route('**/api/v1/admin/reports', route => route.fulfill({ json: reports }))
  await page.route('**/api/v1/admin/users', route => route.fulfill({ json: [{ ...coach, access_enabled: true }] }))
  let release!: () => void
  const pause = new Promise<void>(resolve => { release = resolve })
  let attempts = 0
  await page.route('**/api/v1/admin/sanctions', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] })
    attempts++
    await pause
    return route.fulfill({ json: measure })
  })
  await page.goto('/admin?tab=moderation')
  await page.getByRole('button', { name: 'Aplicar medida' }).click()
  await expect(page.getByRole('button', { name: 'Aplicando…' })).toBeDisabled()
  await expect(page.getByText('Aplicando la medida a María López…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resolver caso' })).toBeDisabled()
  release()
  await expect(page.locator('.report-measures')).toContainText('Vigente hasta')
  expect(attempts).toBe(1)
  await page.getByRole('button', { name: '2 denuncias recibidas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Denuncias recibidas por María López' })
  await expect(dialog.locator('article')).toHaveCount(2)
  await expect(dialog).toContainText('Caso anterior')
  await expect(dialog).toContainText('Archivada')
  await expect(dialog).toContainText('Retirada el')
  await expect(dialog).not.toContainText('Otro usuario')
  await fits(page, '.report-history')
  await page.keyboard.press('Escape')
  await page.goto('/admin?tab=users')
  await page.getByRole('button', { name: '2 denuncias recibidas' }).click()
  await expect(dialog).toBeVisible()
})

test('no cambia el doble tick al leer un mensaje', async ({ page }) => {
  const now = new Date().toISOString()
  await page.route('**/api/v1/conversations', route => route.fulfill({ json: [
    { id: 'chat', consumer_id: user.id, coach_id: coach.id, coach, consumer: user },
  ] }))
  await page.route('**/api/v1/conversations/chat/messages', route => route.fulfill({ json:
    [{}, { delivered_at: now }, { delivered_at: now, read_at: now }].map((receipt, index) => ({
      ...receipt, id: String(index), created_at: now, body: 'Mensaje ' + index, sender_id: user.id, conversation_id: 'chat',
    })),
  }))
  await page.goto('/mensajes')
  await expect(page.locator('.message-meta .lucide-check')).toHaveCount(1)
  await expect(page.getByRole('img', { name: 'Recibido' })).toHaveCount(2)
  await expect(page.locator('.message-meta .lucide-check-check')).toHaveCount(2)
  await expect(page.locator('.chat-messages')).not.toContainText(/Visto|Leído/)
})
