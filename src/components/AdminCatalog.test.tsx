import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { AdminCatalog, type AdminCategory } from './AdminCatalog'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers() })

it('groups subcategories and submits a new one with its parent, generated identifier and chosen icon', async () => {
  const parent: AdminCategory = { id: 'martial', parent_id: null, slug: 'martial', name_es: 'Artes marciales', name_en: 'Martial arts', sort_order: 10, active: true, image_hidden: false }
  const child = { ...parent, id: 'thai', parent_id: parent.id, slug: 'muay-thai', name_es: 'Muay Thai', name_en: 'Muay Thai', sort_order: 7 }
  const created = vi.fn()
  vi.mocked(api).mockResolvedValue({ ...child, id: 'new', name_es: 'Esgrima histórica' })
  render(<AdminCatalog categories={[parent, child]} onSaved={created} onDeleted={vi.fn()} />)

  const disclosure = screen.getByText('Subcategorías (1)')
  expect(disclosure.closest('details')).not.toHaveAttribute('open')
  fireEvent.click(disclosure)
  const children = screen.getByRole('list', { name: 'Subcategorías de Artes marciales' })
  expect(within(children).getByText('muay-thai')).toBeVisible()
  fireEvent.click(disclosure)
  expect(disclosure.closest('details')).not.toHaveAttribute('open')
  fireEvent.change(screen.getByRole('combobox', { name: /^Tipo/ }), { target: { value: 'subcategory' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Categoría principal' }), { target: { value: parent.id } })
  fireEvent.change(screen.getByLabelText('Nombre en español'), { target: { value: 'Esgrima histórica' } })
  fireEvent.change(screen.getByLabelText('Nombre en inglés'), { target: { value: 'Historical fencing' } })
  expect(screen.getByLabelText('Identificador interno')).toHaveValue('esgrima-historica')
  fireEvent.click(screen.getByText('Icono'))
  fireEvent.click(screen.getByRole('radio', { name: 'Raqueta de tenis' }))
  fireEvent.click(screen.getByRole('button', { name: 'Crear subcategoría' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Esgrima histórica')
  expect(api).toHaveBeenCalledWith('/api/v1/admin/categories', {
    method: 'POST',
    body: JSON.stringify({ slug: 'esgrima-historica', name_es: 'Esgrima histórica', name_en: 'Historical fencing', parent_id: parent.id, sort_order: 17, active: true, icon_key: 'tennis' }),
  })
  expect(created).toHaveBeenCalledOnce()
})

it('filters icons by search and group and allows choosing an icon for a main category', async () => {
  const existing: AdminCategory = { id: 'sport', parent_id: null, slug: 'sport', name_es: 'Preparación deportiva', name_en: 'Sports performance', sort_order: 50, active: true, image_hidden: false }
  const created = vi.fn()
  vi.mocked(api).mockResolvedValue({ ...existing, id: 'climb', slug: 'escalada', name_es: 'Escalada', name_en: 'Climbing', sort_order: 60, icon_key: 'climbing' })
  render(<AdminCatalog categories={[existing]} onSaved={created} onDeleted={vi.fn()} />)

  fireEvent.change(screen.getByLabelText('Nombre en español'), { target: { value: 'Escalada' } })
  fireEvent.change(screen.getByLabelText('Nombre en inglés'), { target: { value: 'Climbing' } })
  fireEvent.click(screen.getByText('Icono'))

  const themes = screen.getByRole('combobox', { name: 'Temática de los iconos' })
  fireEvent.change(themes, { target: { value: 'martial' } })
  expect(screen.getByRole('radio', { name: 'Judo / Kimono' })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'Ballet' })).not.toBeInTheDocument()

  fireEvent.change(themes, { target: { value: 'all' } })
  const search = screen.getByRole('searchbox', { name: 'Buscar icono' })
  fireEvent.change(search, { target: { value: 'artes marciales' } })
  expect(screen.getByRole('radio', { name: 'Judo / Kimono' })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'Ballet' })).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'mosqueton' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Escalada / Búlder' }))
  expect(screen.getByText('Icono').closest('summary')).toHaveTextContent('Escalada / Búlder')

  fireEvent.click(screen.getByRole('button', { name: 'Crear categoría principal' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Escalada')
  expect(api).toHaveBeenCalledWith('/api/v1/admin/categories', {
    method: 'POST',
    body: JSON.stringify({ slug: 'escalada', name_es: 'Escalada', name_en: 'Climbing', parent_id: null, sort_order: 60, active: true, icon_key: 'climbing' }),
  })
  expect(created).toHaveBeenCalledOnce()
})

it('edits, archives and restores a category from the same directory', async () => {
  const parent: AdminCategory = { id: 'martial', parent_id: null, slug: 'martial', name_es: 'Artes marciales', name_en: 'Martial arts', sort_order: 10, active: true }
  const edited = { ...parent, name_es: 'Artes marciales y defensa' }
  vi.mocked(api)
    .mockResolvedValueOnce(edited)
    .mockResolvedValueOnce({ ...edited, active: false })
    .mockResolvedValueOnce(edited)

  function Directory() {
    const [item, setItem] = useState(parent)
    return <AdminCatalog categories={[item]} onSaved={setItem} onDeleted={vi.fn()} />
  }

  render(<Directory />)
  fireEvent.click(screen.getByRole('button', { name: 'Editar Artes marciales' }))
  expect(screen.getByLabelText('Nombre en español')).toHaveValue(parent.name_es)
  fireEvent.change(screen.getByLabelText('Nombre en español'), { target: { value: edited.name_es } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Archivar Artes marciales y defensa' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar archivo' }))
  expect(await screen.findByText('No hay categorías principales en esta vista.')).toBeInTheDocument()
  const archivedOnly = screen.getByRole('button', { name: 'Solo archivadas' })
  fireEvent.click(archivedOnly)
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar Artes marciales y defensa' }))
  expect(await screen.findByText('No hay categorías ni subcategorías archivadas.')).toBeInTheDocument()
  fireEvent.click(archivedOnly)
  expect(screen.getByRole('button', { name: 'Archivar Artes marciales y defensa' })).toBeInTheDocument()
  expect(api).toHaveBeenNthCalledWith(2, '/api/v1/admin/categories/martial', { method: 'DELETE' })
  expect(api).toHaveBeenNthCalledWith(3, '/api/v1/admin/categories/martial/restore', { method: 'PATCH' })
})

it('asks before permanently deleting an archived category and removes it from the list', async () => {
  const archived: AdminCategory = { id: 'outdoor', parent_id: null, slug: 'outdoor', name_es: 'Exterior', name_en: 'Outdoors', sort_order: 10, active: false }
  vi.mocked(api).mockResolvedValue({ deleted: true })
  function Directory() {
    const [items, setItems] = useState([archived])
    return <AdminCatalog categories={items} onSaved={vi.fn()} onDeleted={(id) => setItems(items.filter((item) => item.id !== id))} />
  }
  render(<Directory />)
  fireEvent.click(screen.getByRole('button', { name: 'Solo archivadas' }))
  const deleteButton = screen.getByRole('button', { name: 'Eliminar Exterior' })
  fireEvent.click(deleteButton)
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(api).not.toHaveBeenCalled()
  fireEvent.click(deleteButton)
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar definitivamente' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Se ha eliminado «Exterior».')
  expect(screen.queryByRole('button', { name: 'Restaurar Exterior' })).not.toBeInTheDocument()
  expect(api).toHaveBeenCalledWith('/api/v1/admin/categories/outdoor/permanent', { method: 'DELETE' })
})

it('shows only archived entries and keeps an active parent as context for its archived children', () => {
  const parent: AdminCategory = { id: 'martial', parent_id: null, slug: 'martial', name_es: 'Artes marciales', name_en: 'Martial arts', sort_order: 10, active: true }
  const activeChild = { ...parent, id: 'boxing', slug: 'boxeo', parent_id: parent.id, name_es: 'Boxeo' }
  const archivedChild = { ...parent, id: 'judo', slug: 'judo', parent_id: parent.id, name_es: 'Judo', active: false }
  const archivedRoot = { ...parent, id: 'outdoor', slug: 'outdoor', name_es: 'Exterior', active: false }
  render(<AdminCatalog categories={[parent, activeChild, archivedChild, archivedRoot]} onSaved={vi.fn()} onDeleted={vi.fn()} />)

  const filter = screen.getByRole('button', { name: 'Solo archivadas' })
  expect(screen.getByRole('button', { name: 'Archivar Artes marciales' })).toBeVisible()
  fireEvent.click(filter)
  expect(filter).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('button', { name: 'Editar Artes marciales' })).not.toBeInTheDocument()
  const archivedChildren = screen.getByRole('list', { name: 'Subcategorías de Artes marciales' })
  expect(within(archivedChildren).getByRole('button', { name: 'Restaurar Judo' })).toBeVisible()
  expect(within(archivedChildren).queryByText('Boxeo')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Restaurar Exterior' })).toBeVisible()
  fireEvent.click(filter)
  expect(filter).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('button', { name: 'Restaurar Exterior' })).not.toBeInTheDocument()
})

it('clears the success message four seconds after restoring a category', async () => {
  vi.useFakeTimers()
  const category: AdminCategory = { id: 'outdoor', parent_id: null, slug: 'outdoor', name_es: 'Exterior', name_en: 'Outdoors', sort_order: 10, active: false }
  vi.mocked(api).mockResolvedValue({ ...category, active: true })
  render(<AdminCatalog categories={[category]} onSaved={vi.fn()} onDeleted={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Solo archivadas' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restaurar Exterior' })))
  expect(screen.getByRole('status')).toHaveTextContent('Se ha restaurado «Exterior».')
  act(() => vi.advanceTimersByTime(3999))
  expect(screen.getByRole('status')).toBeVisible()
  act(() => vi.advanceTimersByTime(1))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
