import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { getCategoryVisual } from '../lib/media'
import { IconPicker } from './icons/IconPicker'
import { getCategoryIcon, getTrainingIcon } from './icons/trainingIcons'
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


function CategoryRowDetails({
  item,
  parent,
}: {
  item: AdminCategory
  parent?: AdminCategory
}) {
  const Icon = item.parent_id
    ? getTrainingIcon(item.name_es, parent?.slug, item.icon_key, parent?.icon_key)
    : getCategoryIcon(item.slug, item.icon_key)

  return (
    <div className="admin-category-details">
      <span className="admin-category-icon-slot" aria-hidden="true">
        <Icon />
      </span>
      <div className="admin-category-copy">
        <div className="admin-category-title-line">
          <strong>{item.name_es}</strong>
          {item.name_en !== item.name_es && <span className="admin-category-en">{item.name_en}</span>}
          {!item.active && <span className="access-badge revoked">Archivada</span>}
        </div>
        <div className="admin-category-meta">
          <code>{item.slug}</code>
          <span>Orden {item.sort_order}</span>
        </div>
      </div>
    </div>
  )
}

export function AdminCatalog({ categories, onSaved, onDeleted }: {
  categories: AdminCategory[]
  onSaved: (category: AdminCategory) => void
  onDeleted: (id: string) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const catalogHeading = useRef<HTMLHeadingElement>(null)
  const [editing, setEditing] = useState<AdminCategory | null>(null)
  const [confirmation, setConfirmation] = useState<{ id: string; action: 'archive' | 'delete' } | null>(null)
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
  const [archivedOnly, setArchivedOnly] = useState(false)
  const [statusScope, setStatusScope] = useState<'editor' | 'catalog'>('editor')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const mediaAvailable = categories.length === 0 || categories.some((item) => item.image_hidden !== undefined)
  const currentImage = editing ? getCategoryVisual(editing.slug, editing.image_url, editing.image_hidden) : null
  const shownImage = imagePreview ?? (removeImage ? null : currentImage?.src)
  const roots = categories.filter((item) => item.parent_id === null)
  const parents = roots.filter((item) => item.active)
  const selectedParent = roots.find((item) => item.id === parentId)
  const identifier = customIdentifier ?? categoryIdentifier(name)

  const AutoIcon = subcategory
    ? getTrainingIcon(name || identifier, selectedParent?.slug, null, selectedParent?.icon_key)
    : getCategoryIcon(identifier || name)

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
  const visible = (item: AdminCategory) => item.active !== archivedOnly
  const groups = ordered(roots).flatMap((root) => {
    const children = ordered((childrenByParent.get(root.id) ?? []).filter(visible))
    const showRoot = visible(root)
    if (!showRoot && !(archivedOnly && children.length)) return []
    return [{ root, children, showRoot }]
  })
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
          slug: identifier,
          name_es: nameEs,
          name_en: english,
          parent_id: subcategory ? parentId : null,
          sort_order: sortOrder === '' ? proposedOrder : Number(sortOrder),
          active: editing?.active ?? true,
          ...(mediaAvailable ? { icon_key: iconKey || null } : {}),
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
            ? `La categoría se guardó, pero no se pudo actualizar su imagen. ${cause.message}`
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
      setConfirmation(null)
      setNotice(item.active ? `Se ha archivado «${row.name_es}».` : `Se ha restaurado «${row.name_es}».`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cambiar el estado de la categoría.')
    } finally {
      setBusy(false)
    }
  }

  const deleteCategory = async (item: AdminCategory) => {
    setStatusScope('catalog')
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await api(`/api/v1/admin/categories/${item.id}/permanent`, { method: 'DELETE' })
      onDeleted(item.id)
      if (editing?.id === item.id) setEditor(null)
      setConfirmation(null)
      setNotice(`Se ha eliminado «${item.name_es}».`)
      catalogHeading.current?.focus()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo eliminar la categoría.')
    } finally {
      setBusy(false)
    }
  }

  const renderCategory = (item: AdminCategory, parent?: AdminCategory) => {
    const parentRequired = Boolean(item.parent_id && !parents.some((parent) => parent.id === item.parent_id))
    const isEditingRow = editing?.id === item.id
    const action = confirmation?.id === item.id ? confirmation.action : null
    const hasChildren = childrenByParent.has(item.id)

    return (
      <div className={`admin-category-row${isEditingRow ? ' is-editing' : ''}`}>
        <CategoryRowDetails item={item} parent={parent} />
        <div className="admin-category-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Editar ${item.name_es}`}
            disabled={busy}
            onClick={() => {
              setEditor(item)
              setConfirmation(null)
              heading.current?.focus()
            }}
          >
            Editar
          </Button>
          {item.active ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Archivar ${item.name_es}`}
              disabled={busy}
              aria-expanded={action === 'archive'}
              onClick={() => setConfirmation(action === 'archive' ? null : { id: item.id, action: 'archive' })}
            >
              Archivar
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Restaurar ${item.name_es}`}
              disabled={busy || parentRequired}
              title={parentRequired ? 'Restaura primero su categoría principal' : undefined}
              onClick={() => void changeVisibility(item)}
            >
              Restaurar
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label={`Eliminar ${item.name_es}`}
            aria-expanded={action === 'delete'}
            onClick={() => setConfirmation(action === 'delete' ? null : { id: item.id, action: 'delete' })}
          >
            Eliminar
          </Button>
        </div>
        {action && (
          <div className="admin-category-confirm" role="group" aria-label={`${action === 'archive' ? 'Archivar' : 'Eliminar'} ${item.name_es}`}>
            <p>
              {action === 'archive'
                ? `«${item.name_es}» se ocultará del catálogo${hasChildren ? ' junto con sus subcategorías' : ''}. Podrás restaurarla.`
                : hasChildren
                  ? `«${item.name_es}» tiene subcategorías. Muévelas o elimínalas antes de borrar la categoría principal.`
                  : `Se eliminará «${item.name_es}» de forma definitiva.`}
            </p>
            <div className="admin-category-actions">
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirmation(null)}>
                Cancelar
              </Button>
              {action === 'archive' ? (
                <Button type="button" size="sm" disabled={busy} onClick={() => void changeVisibility(item)}>
                  Confirmar archivo
                </Button>
              ) : !hasChildren && (
                <Button type="button" size="sm" variant="outline" className="category-delete-confirm" disabled={busy} onClick={() => void deleteCategory(item)}>
                  Eliminar definitivamente
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="admin-catalog">
      <section className="admin-catalog-editor" aria-labelledby="create-category-title">
        <div className="admin-catalog-section-head">
          <h2 id="create-category-title" ref={heading} tabIndex={-1}>
            {editing ? `Editar ${editing.name_es}` : subcategory ? 'Nueva subcategoría' : 'Nueva categoría'}
          </h2>
        </div>

        <form className="admin-catalog-form" onSubmit={save} aria-busy={busy}>
          <fieldset disabled={busy}>
            <div className="admin-catalog-form-grid">
              <label className={subcategory ? undefined : 'admin-category-kind'}>
                <span id="category-type-label">Tipo</span>
                <select
                  aria-labelledby="category-type-label"
                  value={subcategory ? 'subcategory' : 'category'}
                  onChange={(event) => {
                    setSubcategory(event.target.value === 'subcategory')
                    setSortOrder('')
                  }}
                >
                  <option value="category">Categoría principal</option>
                  <option value="subcategory" disabled={!parents.length || Boolean(editing && childrenByParent.has(editing.id))}>
                    Subcategoría
                  </option>
                </select>
              </label>

              {subcategory && (
                <label>
                  <span>Categoría principal</span>
                  <select
                    required
                    value={parentId}
                    onChange={(event) => {
                      setParentId(event.target.value)
                      setSortOrder('')
                    }}
                  >
                    <option value="">Elige una categoría</option>
                    {ordered(roots.filter((item) => item.id !== editing?.id && (item.active || item.id === editing?.parent_id))).map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name_es}{!item.active && ' (archivada)'}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                <span>Nombre en español</span>
                <input
                  name="name_es"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={100}
                />
              </label>

              <label>
                <span>Nombre en inglés</span>
                <input
                  name="name_en"
                  value={nameEn}
                  onChange={(event) => setNameEn(event.target.value)}
                  required
                  minLength={2}
                  maxLength={100}
                />
              </label>

              <label>
                <span id="category-id-label">Identificador interno</span>
                <input
                  aria-labelledby="category-id-label"
                  name="slug"
                  value={identifier}
                  onChange={(event) => setCustomIdentifier(event.target.value)}
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                  maxLength={80}
                  placeholder="artes-marciales"
                />
              </label>

              <label>
                <span id="category-order-label">Orden de aparición</span>
                <input
                  aria-labelledby="category-order-label"
                  name="sort_order"
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  placeholder={String(proposedOrder)}
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value)}
                />
              </label>
            </div>

            {mediaAvailable && (
              <div className="admin-category-icons">
                <IconPicker
                  key={`${editing?.id ?? 'new'}-${subcategory ? 'sub' : 'root'}`}
                  value={iconKey}
                  onChange={setIconKey}
                  autoIcon={AutoIcon}
                  disabled={busy}
                />
              </div>
            )}

            {mediaAvailable && !subcategory && (
              <div className="admin-category-media">
                <label>
                  <span>{shownImage ? 'Cambiar imagen principal' : 'Imagen principal'}</span>
                  <input
                    key={editing?.id ?? 'new-image'}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-describedby="category-image-hint"
                    onChange={(event) => {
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
                    }}
                  />
                  <small id="category-image-hint">JPG, PNG o WebP, máx. 3 MB.</small>
                </label>
                {shownImage && <img src={shownImage} alt="Vista previa de la imagen principal" width="160" height="90" />}
                {(shownImage || removeImage) && (
                  <div className="admin-category-actions">
                    {removeImage ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => setRemoveImage(false)}>
                        Conservar imagen
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setImageFile(null)
                          setRemoveImage(Boolean(currentImage))
                        }}
                      >
                        Quitar imagen
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {statusScope === 'editor' && error && <p className="form-error" role="alert">{error}</p>}
          {statusScope === 'editor' && notice && (
            <p className="admin-category-created" role="status">
              <CheckCircle2 aria-hidden="true" /> {notice}
            </p>
          )}

          <div className="admin-category-form-actions">
            <Button type="submit" disabled={busy}>
              {busy && statusScope === 'editor' ? 'Guardando…' : editing ? 'Guardar cambios' : subcategory ? 'Crear subcategoría' : 'Crear categoría principal'}
            </Button>
            {editing && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => setEditor(null)}>
                Cancelar
              </Button>
            )}
          </div>
        </form>
      </section>

      <section className="admin-catalog-list" aria-labelledby="catalog-title">
        <div className="admin-catalog-section-head">
          <h2 id="catalog-title" ref={catalogHeading} tabIndex={-1}>Categorías de inicio</h2>
          <Button type="button" size="sm" variant={archivedOnly ? 'primary' : 'outline'} aria-pressed={archivedOnly} disabled={busy}
            onClick={() => {
              setArchivedOnly((current) => !current)
              setConfirmation(null)
            }}
          >
            Solo archivadas
          </Button>
        </div>

        {statusScope === 'catalog' && error && <p className="form-error" role="alert">{error}</p>}
        {statusScope === 'catalog' && notice && (
          <p className="admin-category-created" role="status">
            <CheckCircle2 aria-hidden="true" /> {notice}
          </p>
        )}

        {!groups.length && !ungrouped.length && (
          <p className="admin-category-empty">
            {archivedOnly ? 'No hay categorías ni subcategorías archivadas.' : 'No hay categorías principales en esta vista.'}
          </p>
        )}

        {groups.length > 0 && (
          <ul className="admin-category-groups">
            {groups.map(({ root, children, showRoot }) => (
              <li key={root.id}>
                {showRoot ? renderCategory(root) : <strong>{root.name_es}</strong>}
                {children.length > 0 && (
                  <details className="admin-category-disclosure" open={archivedOnly}>
                    <summary aria-label={`Subcategorías de ${root.name_es}`}>Subcategorías ({children.length})</summary>
                    <ul className="admin-category-children" aria-label={`Subcategorías de ${root.name_es}`}>
                      {children.map((child) => (
                        <li key={child.id}>{renderCategory(child, root)}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}

        {ungrouped.length > 0 && (
          <>
            <h3 className="admin-category-ungrouped-title">Categorías fuera de la jerarquía</h3>
            <ul className="admin-category-groups">
              {ordered(ungrouped).map((item) => (
                <li key={item.id}>{renderCategory(item)}</li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
