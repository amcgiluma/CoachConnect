import { useState, type FormEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { Button } from './ui/button'

export type AdminCategory = {
  id: string
  slug: string
  name_es: string
  name_en: string
  parent_id: string | null
  sort_order: number
  active: boolean
}

function categoryIdentifier(name: string) {
  return name.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80).replace(/-$/, '')
}

function CategoryDetails({ item }: { item: AdminCategory }) {
  return <div className="admin-category-details">
    <div><strong>{item.name_es}</strong>{item.name_en !== item.name_es && <span>{item.name_en}</span>}</div>
    <dl>
      <div><dt>Identificador</dt><dd><code>{item.slug}</code></dd></div>
      <div><dt>Orden</dt><dd>{item.sort_order}</dd></div>
      <div><dt>Estado</dt><dd className={`access-badge ${item.active ? 'active' : 'revoked'}`}>{item.active ? 'Activa' : 'Archivada'}</dd></div>
    </dl>
  </div>
}

export function AdminCatalog({ categories, onCreated }: {
  categories: AdminCategory[]
  onCreated: (category: AdminCategory) => void
}) {
  const [subcategory, setSubcategory] = useState(false)
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')
  const [customIdentifier, setCustomIdentifier] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState('')
  const roots = categories.filter((item) => item.parent_id === null)
  const parents = roots.filter((item) => item.active)
  const identifier = customIdentifier ?? categoryIdentifier(name)
  const childrenByParent = new Map<string, AdminCategory[]>()
  for (const item of categories) {
    if (!item.parent_id) continue
    const siblings = childrenByParent.get(item.parent_id) ?? []
    siblings.push(item)
    childrenByParent.set(item.parent_id, siblings)
  }
  const siblings = subcategory ? childrenByParent.get(parentId) ?? [] : roots
  const proposedOrder = Math.min(10000, Math.max(0, ...siblings.map((item) => item.sort_order)) + 10)
  const ordered = (items: AdminCategory[]) => [...items].sort((a, b) => a.sort_order - b.sort_order || a.name_es.localeCompare(b.name_es, 'es'))
  const rootIds = new Set(roots.map((item) => item.id))
  const ungrouped = categories.filter((item) => item.parent_id && !rootIds.has(item.parent_id))

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const formData = new FormData(form)
    const nameEs = name.trim()
    const nameEn = String(formData.get('name_en') ?? '').trim()
    setError('')
    setCreated('')
    if (nameEs.length < 2 || nameEn.length < 2) {
      setError('Escribe un nombre de al menos dos caracteres en cada idioma.')
      return
    }
    if (!identifier) {
      setError('Escribe un identificador con letras sin tilde, números o guiones.')
      return
    }
    setBusy(true)
    try {
      const row = await api<AdminCategory>('/api/v1/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          slug: identifier, name_es: nameEs, name_en: nameEn, parent_id: subcategory ? parentId : null,
          sort_order: sortOrder === '' ? proposedOrder : Number(sortOrder), active: true,
        }),
      })
      onCreated(row)
      form.reset()
      setName('')
      setCustomIdentifier(null)
      setSortOrder('')
      setCreated(row.name_es)
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 409
        ? 'Ese identificador ya existe. Escribe otro en «Identificador interno».'
        : cause instanceof Error ? cause.message : 'No se pudo crear la categoría.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="admin-catalog">
    <section aria-labelledby="create-category-title">
      <h2 id="create-category-title">Crear categoría</h2>
      <form className="admin-catalog-form" onSubmit={create} aria-busy={busy}>
        <fieldset disabled={busy}>
          <div className="admin-catalog-form-grid">
            <label>
              <span id="category-type-label">Tipo</span>
              <select aria-labelledby="category-type-label" value={subcategory ? 'subcategory' : 'category'} onChange={(event) => {
                setSubcategory(event.target.value === 'subcategory')
                setSortOrder('')
              }} aria-describedby="category-type-hint">
                <option value="category">Categoría principal</option>
                <option value="subcategory" disabled={!parents.length}>Subcategoría</option>
              </select>
              <small id="category-type-hint">{subcategory ? 'Aparece como respuesta al elegir su categoría principal.' : 'Aparece en el selector de actividades de inicio.'}</small>
            </label>
            {subcategory && <label>
              <span>Categoría principal</span>
              <select required value={parentId} onChange={(event) => { setParentId(event.target.value); setSortOrder('') }}>
                <option value="">Elige una categoría principal</option>
                {ordered(parents).map((item) => <option value={item.id} key={item.id}>{item.name_es}</option>)}
              </select>
            </label>}
            <label>
              <span>Nombre en español</span>
              <input name="name_es" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={100} />
            </label>
            <label>
              <span>Nombre en inglés</span>
              <input name="name_en" required minLength={2} maxLength={100} />
            </label>
            <label>
              <span id="category-id-label">Identificador interno</span>
              <input aria-labelledby="category-id-label" name="slug" value={identifier} onChange={(event) => setCustomIdentifier(event.target.value)} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={80}
                aria-describedby="category-id-hint" placeholder="Ej. artes-marciales" />
              <small id="category-id-hint">Se genera a partir del nombre. CoachConnect lo usa para identificar la categoría en las búsquedas.</small>
            </label>
            <label>
              <span id="category-order-label">Orden de aparición</span>
              <input aria-labelledby="category-order-label" name="sort_order" type="number" min={0} max={10000} step={1} placeholder={String(proposedOrder)} value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)} aria-describedby="category-order-hint" />
              <small id="category-order-hint">Los números más bajos salen primero. Si lo dejas vacío, se usará {proposedOrder}.</small>
            </label>
          </div>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        {created && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> Se ha creado «{created}».</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Guardando…' : subcategory ? 'Crear subcategoría' : 'Crear categoría principal'}</Button>
      </form>
    </section>

    <section aria-labelledby="catalog-title">
      <h2 id="catalog-title">Categorías de inicio</h2>
      {!roots.length && <p>Todavía no hay categorías principales.</p>}
      <ul className="admin-category-groups">
        {ordered(roots).map((item) => {
          const children = ordered(childrenByParent.get(item.id) ?? [])
          return <li key={item.id}>
            <CategoryDetails item={item} />
            <p className="admin-category-subheading">{children.length ? 'Subcategorías' : 'Sin subcategorías'}</p>
            {children.length > 0 && <ul aria-label={`Subcategorías de ${item.name_es}`}>
              {children.map((child) => <li key={child.id}><CategoryDetails item={child} /></li>)}
            </ul>}
          </li>
        })}
      </ul>
      {ungrouped.length > 0 && <>
        <h3>Categorías fuera de la jerarquía</h3>
        <ul className="admin-category-groups">{ordered(ungrouped).map((item) => <li key={item.id}><CategoryDetails item={item} /></li>)}</ul>
      </>}
    </section>
  </div>
}
