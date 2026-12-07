import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { AdminCatalog, type AdminCategory } from './AdminCatalog'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('groups subcategories and submits a new one with its parent and a generated identifier', async () => {
  const parent: AdminCategory = { id: 'martial', parent_id: null, slug: 'martial', name_es: 'Artes marciales', name_en: 'Martial arts', sort_order: 10, active: true }
  const child = { ...parent, id: 'thai', parent_id: parent.id, slug: 'muay-thai', name_es: 'Muay Thai', name_en: 'Muay Thai', sort_order: 7 }
  const created = vi.fn()
  vi.mocked(api).mockResolvedValue({ ...child, id: 'new', name_es: 'Esgrima histórica' })
  render(<AdminCatalog categories={[parent, child]} onCreated={created} />)

  const children = screen.getByRole('list', { name: 'Subcategorías de Artes marciales' })
  expect(within(children).getByText('muay-thai')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: /^Tipo/ }), { target: { value: 'subcategory' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Categoría principal' }), { target: { value: parent.id } })
  fireEvent.change(screen.getByLabelText('Nombre en español'), { target: { value: 'Esgrima histórica' } })
  fireEvent.change(screen.getByLabelText('Nombre en inglés'), { target: { value: 'Historical fencing' } })
  expect(screen.getByLabelText('Identificador interno')).toHaveValue('esgrima-historica')
  fireEvent.click(screen.getByRole('button', { name: 'Crear subcategoría' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Esgrima histórica')
  expect(api).toHaveBeenCalledWith('/api/v1/admin/categories', {
    method: 'POST',
    body: JSON.stringify({ slug: 'esgrima-historica', name_es: 'Esgrima histórica', name_en: 'Historical fencing', parent_id: parent.id, sort_order: 17, active: true }),
  })
  expect(created).toHaveBeenCalledOnce()
})
