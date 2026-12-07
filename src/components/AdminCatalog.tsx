import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { getCategoryVisual } from '../lib/media'
import { getTrainingIcon, trainingIconOptions } from './icons/trainingIcons'
import { Button } from './ui/button'

export type AdminCategory = {
  id: string
  slug: string
  name_es: string
  name_en: string
  parent_id: string | null
  sort_order: number
  active: boolean
  image_url?: string | null
  image_hidden?: boolean
  icon_key?: string | null
}

function categoryIdentifier(name: string) {
  return name.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80).replace(/-$/, '')
}

function CategoryDetails({ item }: { item: AdminCategory }) {
  const Icon = item.icon_key ? getTrainingIcon(item.name_es, undefined, item.icon_key) : null
  return <div className="admin-category-details">
    <div><strong>{Icon && <Icon aria-hidden="true" />} {item.name_es}</strong>{item.name_en !== item.name_es && <span>{item.name_en}</span>}</div>
    <dl>
      <div><dt>Identificador</dt><dd><code>{item.slug}</code></dd></div>
      <div><dt>Orden</dt><dd>{item.sort_order}</dd></div>
      <div><dt>Estado</dt><dd className={`access-badge ${item.active ? 'active' : 'revoked'}`}>{item.active ? 'Activa' : 'Archivada'}</dd></div>
    </dl>
  </div>
}

export function AdminCatalog({ categories, onSaved }: {
  categories: AdminCategory[]
  onSaved: (category: AdminCategory) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [editing, setEditing] = useState<AdminCategory | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<string | null>(null)
  const [subcategory, setSubcategory] = useState(false)
  const [parentId, setParentId] = useState('')
  const [name, setName] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [customIdentifier, setCustomIdentifier] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState('')
  const [iconKey, setIconKey] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [removeImage, setRemoveImage] = useState(false)
  const [imagePreview, setImagePreview] = useState<string | null>(null)

  useEffect(() => {
    if (!imageFile) {
      setImagePreview(null)
      return
    }
    const url = URL.createObjectURL(imageFile)
    setImagePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [statusScope, setStatusScope] = useState<'editor' | 'catalog'>('editor')
  const [notice, setNotice] = useState('')
  const mediaAvailable = categories.some((item) => item.image_hidden !== undefined)
  const currentImage = editing ? getCategoryVisual(editing.slug, editing.image_url, editing.image_hidden) : null
  const shownImage = imagePreview ?? (removeImage ? null : currentImage?.src)
  const selectedIconName = trainingIconOptions.find((item) => item.id === iconKey)?.name ?? 'Automático'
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
  const visible = (item: AdminCategory) => showArchived || item.active
  const visibleRoots = roots.filter(visible)
  const ungrouped = categories.filter((item) => item.parent_id && !rootIds.has(item.parent_id) && visible(item))

  const setEditor = (item: AdminCategory | null, preserveParent = false) => {
    setEditing(item)
    if (!preserveParent) {
      setSubcategory(Boolean(item?.parent_id))
      setParentId(item?.parent_id ?? '')
    }
    setName(item?.name_es ?? '')
    setNameEn(item?.name_en ?? '')
    setCustomIdentifier(item?.slug ?? null)
    setSortOrder(item ? String(item.sort_order) : '')
    setIconKey(item?.icon_key ?? '')
    setImageFile(null)
    setRemoveImage(false)
    setError('')
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const nameEs = name.trim()
    const english = nameEn.trim()
    setStatusScope('editor')
    setError('')
    setNotice('')
    if (nameEs.length < 2 || english.length < 2) {
      setError('Escribe un nombre de al menos dos caracteres en cada idioma.')
      return
    }
    if (!identifier) {
      setError('Escribe un identificador con letras sin tilde, números o guiones.')
      return
    }
    setBusy(true)
    try {
      let row = await api<AdminCategory>(editing ? `/api/v1/admin/categories/${editing.id}` : '/api/v1/admin/categories', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          slug: identifier, name_es: nameEs, name_en: english, parent_id: subcategory ? parentId : null,
          sort_order: sortOrder === '' ? proposedOrder : Number(sortOrder), active: editing?.active ?? true,
          ...(mediaAvailable && subcategory ? { icon_key: iconKey || null } : {}),
        }),
      })
      if (!subcategory && (imageFile || removeImage)) {
        const imagePath = `/api/v1/admin/categories/${row.id}/image`
        try {
          row = await api<AdminCategory>(imagePath, imageFile
            ? { method: 'PUT', headers: { 'Content-Type': imageFile.type || 'application/octet-stream' }, body: imageFile }
            : { method: 'DELETE' })
        } catch (cause) {
          onSaved(row)
          setEditing(row)
          setCustomIdentifier(row.slug)
          setSortOrder(String(row.sort_order))
          setError(cause instanceof Error
            ? `La categoría se guardó. No se pudo actualizar su imagen. ${cause.message}`
            : 'La categoría se guardó. Vuelve a intentar el cambio de imagen.')
          return
        }
      }
      onSaved(row)
      setNotice(editing ? `Se ha actualizado «${row.name_es}».` : `Se ha creado «${row.name_es}».`)
      setEditor(null, !editing)
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 409
        ? 'Ese identificador ya existe. Escribe otro en «Identificador interno».'
        : cause instanceof Error ? cause.message : 'No se pudo guardar la categoría.')
    } finally {
      setBusy(false)
    }
  }

  const changeVisibility = async (item: AdminCategory) => {
    setStatusScope('catalog')
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const row = await api<AdminCategory>(`/api/v1/admin/categories/${item.id}${item.active ? '' : '/restore'}`, {
        method: item.active ? 'DELETE' : 'PATCH',
      })
      onSaved(row)
      if (editing?.id === item.id) setEditing(row)
      setArchiveTarget(null)
      setNotice(item.active ? `Se ha retirado «${row.name_es}» del catálogo.` : `Se ha restaurado «${row.name_es}».`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cambiar el estado de la categoría.')
    } finally {
      setBusy(false)
    }
  }

  const renderCategory = (item: AdminCategory) => {
    const parentRequired = Boolean(item.parent_id && !parents.some((parent) => parent.id === item.parent_id))
    return <>
      <CategoryDetails item={item} />
      <div className="admin-category-actions">
        <Button type="button" size="sm" variant="outline" aria-label={`Editar ${item.name_es}`} disabled={busy} onClick={() => {
          setEditor(item)
          setArchiveTarget(null)
          heading.current?.focus()
        }}>Editar</Button>
        {item.active
          ? <Button type="button" size="sm" variant="outline" aria-label={`Eliminar ${item.name_es} del catálogo`} disabled={busy}
              aria-expanded={archiveTarget === item.id} onClick={() => setArchiveTarget(item.id)}>Eliminar</Button>
          : <Button type="button" size="sm" variant="outline" aria-label={`Restaurar ${item.name_es}`} disabled={busy || parentRequired}
              title={parentRequired ? 'Restaura primero su categoría principal' : undefined}
              onClick={() => void changeVisibility(item)}>Restaurar</Button>}
      </div>
      {archiveTarget === item.id && <div className="admin-category-confirm" role="group" aria-label={`Retirar ${item.name_es}`}>
        <p>«{item.name_es}» dejará de aparecer en el catálogo público{childrenByParent.has(item.id) ? ', junto con sus subcategorías' : ''}. Podrás restaurarla.</p>
        <div className="admin-category-actions">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setArchiveTarget(null)}>Cancelar</Button>
          <Button type="button" size="sm" disabled={busy} onClick={() => void changeVisibility(item)}>Confirmar retirada</Button>
        </div>
      </div>}
    </>
  }

  return <div className="admin-catalog">
    <section aria-labelledby="create-category-title">
      <h2 id="create-category-title" ref={heading} tabIndex={-1}>{editing ? `Editar ${editing.name_es}` : 'Crear categoría'}</h2>
      <form className="admin-catalog-form" onSubmit={save} aria-busy={busy}>
        <fieldset disabled={busy}>
          <div className="admin-catalog-form-grid">
            <label>
              <span id="category-type-label">Tipo</span>
              <select aria-labelledby="category-type-label" value={subcategory ? 'subcategory' : 'category'} onChange={(event) => {
                setSubcategory(event.target.value === 'subcategory')
                setSortOrder('')
              }} aria-describedby="category-type-hint">
                <option value="category">Categoría principal</option>
                <option value="subcategory" disabled={!parents.length || Boolean(editing && childrenByParent.has(editing.id))}>Subcategoría</option>
              </select>
              <small id="category-type-hint">{subcategory ? 'Aparece como respuesta al elegir su categoría principal.' : 'Aparece en el selector de actividades de inicio.'}</small>
            </label>
            {subcategory && <label>
              <span>Categoría principal</span>
              <select required value={parentId} onChange={(event) => { setParentId(event.target.value); setSortOrder('') }}>
                <option value="">Elige una categoría principal</option>
                {ordered(roots.filter((item) => item.id !== editing?.id && (item.active || item.id === editing?.parent_id))).map((item) =>
                  <option value={item.id} key={item.id}>{item.name_es}{!item.active && ' (archivada)'}</option>
                )}
              </select>
            </label>}
            <label>
              <span>Nombre en español</span>
              <input name="name_es" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={100} />
            </label>
            <label>
              <span>Nombre en inglés</span>
              <input name="name_en" value={nameEn} onChange={(event) => setNameEn(event.target.value)} required minLength={2} maxLength={100} />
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
          {mediaAvailable && !subcategory && <div className="admin-category-media">
            <label>
              <span>{shownImage ? 'Cambiar imagen principal' : 'Añadir imagen principal'}</span>
              <input key={editing?.id ?? 'new-image'} type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="category-image-hint" onChange={(event) => {
                const file = event.target.files?.[0]
                event.currentTarget.value = ''
                if (!file) return
                setStatusScope('editor')
                setError('')
                if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
                  setError('Elige una imagen JPG, PNG o WebP de hasta 3 MB.')
                  return
                }
                setImageFile(file)
                setRemoveImage(false)
              }} />
              <small id="category-image-hint">JPG, PNG o WebP de hasta 3 MB. Se verá en el selector de inicio y en el cuestionario.</small>
            </label>
            {shownImage && <img src={shownImage} alt="Vista previa de la imagen principal" width="160" height="90" />}
            {(shownImage || removeImage) && <div className="admin-category-actions">
              {removeImage
                ? <Button type="button" size="sm" variant="outline" onClick={() => setRemoveImage(false)}>Conservar imagen</Button>
                : <Button type="button" size="sm" variant="outline" onClick={() => {
                  setImageFile(null)
                  setRemoveImage(Boolean(currentImage))
                }}>Quitar imagen</Button>}
            </div>}
          </div>}
          {mediaAvailable && subcategory && <details className="admin-category-icons" key={editing?.id ?? 'new-icon'}>
            <summary>Icono de la subcategoría <span>{selectedIconName}</span></summary>
            <div className="admin-category-icon-grid" role="group" aria-label="Iconos disponibles">
              <label className="admin-category-icon-label">
                <input type="radio" name="category-icon" checked={!iconKey} onChange={() => setIconKey('')} />
                Automático
              </label>
              {trainingIconOptions.map(({ id, name: iconName, icon: Icon }) => <label className="admin-category-icon-label" key={id}>
                <input type="radio" name="category-icon" checked={iconKey === id} onChange={() => setIconKey(id)} />
                <Icon aria-hidden="true" />
                <span>{iconName}</span>
              </label>)}
            </div>
          </details>}
        </fieldset>
        {statusScope === 'editor' && error && <p className="form-error" role="alert">{error}</p>}
        {statusScope === 'editor' && notice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {notice}</p>}
        <div className="admin-category-actions">
          <Button type="submit" disabled={busy}>{editing ? 'Guardar cambios' : subcategory ? 'Crear subcategoría' : 'Crear categoría principal'}</Button>
          {editing && <Button type="button" variant="outline" disabled={busy} onClick={() => setEditor(null)}>Cancelar edición</Button>}
        </div>
      </form>
    </section>

    <section aria-labelledby="catalog-title">
      <h2 id="catalog-title">Categorías de inicio</h2>
      <label className="admin-category-archive-filter">
        <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
        Mostrar archivadas
      </label>
      {statusScope === 'catalog' && error && <p className="form-error" role="alert">{error}</p>}
      {statusScope === 'catalog' && notice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {notice}</p>}
      {!visibleRoots.length && <p>No hay categorías principales en esta vista.</p>}
      <ul className="admin-category-groups">
        {ordered(visibleRoots).map((item) => {
          const children = ordered((childrenByParent.get(item.id) ?? []).filter(visible))
          return <li key={item.id}>
            {renderCategory(item)}
            <p className="admin-category-subheading">{children.length ? 'Subcategorías' : 'Sin subcategorías'}</p>
            {children.length > 0 && <ul aria-label={`Subcategorías de ${item.name_es}`}>
              {children.map((child) => <li key={child.id}>{renderCategory(child)}</li>)}
            </ul>}
          </li>
        })}
      </ul>
      {ungrouped.length > 0 && <>
        <h3>Categorías fuera de la jerarquía</h3>
        <ul className="admin-category-groups">{ordered(ungrouped).map((item) => <li key={item.id}>{renderCategory(item)}</li>)}</ul>
      </>}
    </section>
  </div>
}
