import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { clearPublicCache } from '../lib/publicCache'
import { TrainingAttachment } from './TrainingAttachment'

afterEach(() => {
  cleanup()
  clearPublicCache()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

it('passes the chosen slot and service from a conversation to checkout', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  const offer = { id: 'svc', name: 'Fuerza', price_cents: 2500, duration_minutes: 60 }
  const slot = { starts_at: '2031-02-11T12:00:00', ends_at: '2031-02-11T13:00:00' }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async path => new Response(JSON.stringify(
    String(path).includes('/slots?') ? { items: [slot] } : { coach_services: [offer] },
  )))
  const item = { id: 'msg', conversation_id: 'chat', sender_id: 'trainer', service_id: offer.id, body: offer.name, created_at: '' }
  function Destination() {
    const { state, search } = useLocation()
    return <p>{state.conversationId} {state.bookingDraft.slot} {search}</p>
  }
  render(<MemoryRouter><Routes>
    <Route path="/" element={<TrainingAttachment item={item} own={false} />} />
    <Route path="/entrenadores/trainer" element={<Destination />} />
  </Routes></MemoryRouter>)
  fireEvent.click(await screen.findByText('Elegir hora'))
  fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
  fireEvent.click(screen.getByText('Continuar con la reserva'))
  expect(screen.getByText('chat 2031-02-11T12:00:00 ?training=svc&reserve=1')).toBeVisible()
})

it('shows cover, schedule, date range, location and description in chat training card', async () => {
  const offer = {
    id: 'svc-rich',
    name: 'Fuerza funcional',
    description: 'Trabajo adaptado a tus objetivos',
    mode: 'presencial',
    public_area_label: 'Centro, Málaga',
    cover_url: 'https://cdn.example.com/cover.jpg',
    price_cents: 3500,
    duration_minutes: 60,
    available_weekdays: [0, 2, 4],
    available_start_time: '09:00:00',
    available_end_time: '18:00:00',
    booking_start_date: '2027-01-04',
    booking_end_date: '2027-03-04',
  }
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ coach_services: [offer] })))
  const item = { id: 'msg-2', conversation_id: 'chat', sender_id: 'trainer-2', service_id: offer.id, body: offer.name, created_at: '' }
  render(<MemoryRouter><TrainingAttachment item={item} own={false} /></MemoryRouter>)
  expect(await screen.findByText('Fuerza funcional')).toBeVisible()
  expect(screen.getByText(/Lun, Mié, Vie · 09:00–18:00/)).toBeVisible()
  expect(screen.getByText(/Del 4 ene al 4 mar/)).toBeVisible()
  expect(screen.getByText('Centro, Málaga')).toBeVisible()
  expect(screen.getByText('Trabajo adaptado a tus objetivos')).toBeVisible()
})
