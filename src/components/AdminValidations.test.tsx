import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { AdminCoachValidation, AdminValidationQueue } from './AdminValidations'
import { api } from '../lib/api'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('links the pending accreditation and video to one coach record', async () => {
  vi.mocked(api).mockResolvedValue({
    total: 1,
    items: [{
      coach_id: 'marta', display_name: 'Marta Entrenadora', submitted_at: '2026-12-01T10:00:00Z',
      verification_status: 'credentials_submitted', credential_pending: true, video_pending: true,
    }],
  })
  render(<MemoryRouter><AdminValidationQueue page={1} onPageChange={vi.fn()} /></MemoryRouter>)

  expect(await screen.findByRole('link', { name: 'Marta Entrenadora' })).toHaveAttribute('href', '/admin?coach=marta&page=1')
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByText('Acreditación pendiente')).toBeInTheDocument()
  expect(screen.getByText('Vídeo pendiente')).toBeInTheDocument()
})

it('asks for changes on the selected video without changing an approved accreditation', async () => {
  const credential = { id: 'document-1', title: 'Técnico deportivo', status: 'approved', reviewed_at: '2026-12-02T10:00:00Z', reviewer: { display_name: 'Ana' } }
  const video = { id: 'video-1', status: 'pending', current: true }
  const detail = { display_name: 'Marta Entrenadora', verification_status: 'verified', credentials: [credential], videos: [video] }
  const note = 'Vuelve a grabar el vídeo con sonido.'
  let saved = false
  vi.mocked(api).mockImplementation(async (_path, options) => {
    if (options?.method === 'PATCH') {
      saved = true
      return { verification_status: 'verified' }
    }
    return saved ? { ...detail, videos: [{ ...video, status: 'rejected', review_note: note }] } : detail
  })
  const updateCredential = vi.fn()

  render(<MemoryRouter><AdminCoachValidation coachId="marta" backTo="/admin?tab=users" fromUsers onVerificationChange={updateCredential} /></MemoryRouter>)

  const videoSection = await screen.findByRole('region', { name: 'Vídeo promocional opcional' })
  fireEvent.click(within(videoSection).getByRole('button', { name: 'Pedir cambios' }))
  const submit = within(videoSection).getByRole('button', { name: 'Enviar solicitud de cambios' })
  expect(submit).toBeDisabled()
  fireEvent.change(within(videoSection).getByRole('textbox'), { target: { value: note } })
  fireEvent.click(submit)

  await waitFor(() => expect(within(videoSection).getByText(note, { selector: 'p' })).toBeInTheDocument())
  expect(api).toHaveBeenCalledWith('/api/v1/admin/videos/marta', {
    method: 'PATCH', body: JSON.stringify({ status: 'rejected', note, submission_id: 'video-1' }),
  })
  expect(updateCredential).not.toHaveBeenCalled()
  expect(screen.getByText('Aprobado')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Volver a usuarios' })).toHaveAttribute('href', '/admin?tab=users')
})
