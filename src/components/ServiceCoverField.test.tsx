import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ServiceCoverField } from './ServiceCoverField'
import { AdminServiceCovers } from './AdminServiceCovers'
import * as apiModule from '../lib/api'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ServiceCoverField', () => {
  it('shows category fallback and upload CTA when no custom cover is set, and rejects invalid files', () => {
    render(
      <ServiceCoverField
        categorySlug="martial"
        discipline="Boxeo"
        selection={null}
        removed={false}
        onSelectionChange={vi.fn()}
        onRemovedChange={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: /subir portada/i })).toBeInTheDocument()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).not.toBeNull()

    const badFile = new File([new Uint8Array(64)], 'doc.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [badFile] } })
    expect(screen.getByRole('alert')).toHaveTextContent(/JPG, PNG o WebP/i)
  })

  it('shows change/remove actions for saved cover and moderation note when removed by admin', () => {
    const onRemovedChange = vi.fn()
    const { rerender } = render(
      <ServiceCoverField
        existingCoverUrl="https://cdn.example/cover.webp"
        categorySlug="fitness"
        selection={null}
        removed={false}
        onSelectionChange={vi.fn()}
        onRemovedChange={onRemovedChange}
      />,
    )

    expect(screen.getByRole('button', { name: /cambiar/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /quitar/i }))
    expect(onRemovedChange).toHaveBeenCalledWith(true)

    rerender(
      <ServiceCoverField
        existingCoverUrl={null}
        categorySlug="fitness"
        removedByAdminAt="2026-12-11T16:00:00Z"
        removalReason="Imagen borrosa"
        selection={null}
        removed={false}
        onSelectionChange={vi.fn()}
        onRemovedChange={onRemovedChange}
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('Portada retirada por moderación: Imagen borrosa')
  })
})

describe('AdminServiceCovers', () => {
  it('lists published covers and lets an admin remove one with a reason', async () => {
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, init) => {
      if (path === '/api/v1/admin/service-covers') {
        return [
          {
            service_id: 'svc-1',
            service_name: 'Boxeo técnico 1:1',
            mode: 'presencial',
            coach_id: 'coach-1',
            coach_name: 'Marcos Sanz',
            coach_avatar_url: null,
            discipline: 'Boxeo',
            icon_key: 'boxing',
            cover_url: 'https://cdn.example/boxeo.webp',
            cover_thumb_url: 'https://cdn.example/boxeo-thumb.webp',
            cover_updated_at: '2026-12-11T16:30:00Z',
          },
        ]
      }
      if (path === '/api/v1/admin/services/svc-1/cover' && init?.method === 'DELETE') {
        return { removed: true, service_id: 'svc-1' }
      }
      return []
    })

    render(<AdminServiceCovers />)

    expect(await screen.findByText('Boxeo técnico 1:1')).toBeInTheDocument()
    expect(screen.getByText('Marcos Sanz')).toBeInTheDocument()
    const img = screen.getByRole('img', { name: 'Boxeo técnico 1:1' })
    expect(img).toHaveAttribute('loading', 'lazy')

    fireEvent.click(screen.getByRole('button', { name: /retirar portada/i }))
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'Texto promocional' } })
    fireEvent.click(screen.getByRole('button', { name: /confirmar retirada/i }))

    await waitFor(() => expect(screen.queryByText('Boxeo técnico 1:1')).not.toBeInTheDocument())
    expect(apiSpy).toHaveBeenCalledWith(
      '/api/v1/admin/services/svc-1/cover',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ reason: 'Texto promocional' }),
      }),
    )
  })
})
