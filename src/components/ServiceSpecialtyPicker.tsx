import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Search, X } from 'lucide-react'
import { getCategoryIcon, getTrainingIcon } from './icons/trainingIcons'

export type RawCatalogCategory = {
  id: string
  slug?: string | null
  name_es: string
  name_en?: string | null
  parent_id?: string | null
  sort_order?: number | null
  active?: boolean | null
  icon_key?: string | null
}

export type ServiceSpecialtyItem = {
  id: string
  slug: string
  name: string
  nameEn?: string
  iconKey?: string | null
  parentId: string
  parentSlug: string
  parentName: string
}

export type ServiceCategoryGroup = {
  id: string
  slug: string
  name: string
  subcategories: ServiceSpecialtyItem[]
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function buildServiceCategoryGroups(rows: RawCatalogCategory[]): ServiceCategoryGroup[] {
  const activeRows = rows.filter((row) => row.active !== false)
  const sortRows = (a: RawCatalogCategory, b: RawCatalogCategory) =>
    (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.name_es.localeCompare(b.name_es, 'es')

  const parents = activeRows.filter((row) => !row.parent_id).sort(sortRows)
  const childrenByParent = new Map<string, RawCatalogCategory[]>()
  const orphans: RawCatalogCategory[] = []

  for (const row of activeRows) {
    if (!row.parent_id) continue
    const list = childrenByParent.get(row.parent_id)
    if (list) list.push(row)
    else childrenByParent.set(row.parent_id, [row])
  }

  const parentIds = new Set(parents.map((p) => p.id))
  for (const row of activeRows) {
    if (row.parent_id && !parentIds.has(row.parent_id)) orphans.push(row)
  }

  const groups: ServiceCategoryGroup[] = []
  for (const parent of parents) {
    const children = (childrenByParent.get(parent.id) || []).sort(sortRows)
    if (!children.length) continue
    const parentSlug = parent.slug || parent.id
    groups.push({
      id: parent.id,
      slug: parentSlug,
      name: parent.name_es,
      subcategories: children.map((child) => ({
        id: child.id,
        slug: child.slug || child.id,
        name: child.name_es,
        nameEn: child.name_en || undefined,
        iconKey: child.icon_key ?? null,
        parentId: parent.id,
        parentSlug,
        parentName: parent.name_es,
      })),
    })
  }

  if (orphans.length) {
    orphans.sort(sortRows)
    groups.push({
      id: 'otras',
      slug: 'otras',
      name: 'Otras especialidades',
      subcategories: orphans.map((child) => ({
        id: child.id,
        slug: child.slug || child.id,
        name: child.name_es,
        nameEn: child.name_en || undefined,
        iconKey: child.icon_key ?? null,
        parentId: 'otras',
        parentSlug: 'otras',
        parentName: 'Otras especialidades',
      })),
    })
  }

  return groups
}

type ServiceSpecialtyPickerProps = {
  groups: ServiceCategoryGroup[]
  value: string
  onChange: (categoryId: string, item: ServiceSpecialtyItem | null) => void
  error?: string
  fallbackLabel?: string
}

export function ServiceSpecialtyPicker({
  groups,
  value,
  onChange,
  error,
  fallbackLabel,
}: ServiceSpecialtyPickerProps) {
  const inputId = useId()
  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [activeParentId, setActiveParentId] = useState<string>('')
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  const allItems = useMemo(
    () => groups.flatMap((group) => group.subcategories),
    [groups],
  )

  const selectedItem = useMemo(
    () => allItems.find((item) => item.id === value) ?? null,
    [allItems, value],
  )

  useEffect(() => {
    if (selectedItem?.parentId) {
      setActiveParentId(selectedItem.parentId)
    }
  }, [selectedItem?.parentId])

  const normalizedQuery = normalizeSearchText(query)
  const isSearching = normalizedQuery.length > 0

  const searchMatches = useMemo(() => {
    if (!isSearching) return []
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean)
    return allItems.filter((item) => {
      const haystack = normalizeSearchText(
        `${item.name} ${item.nameEn || ''} ${item.parentName} ${item.slug}`,
      )
      return tokens.every((token) => haystack.includes(token))
    })
  }, [allItems, isSearching, normalizedQuery])

  useEffect(() => {
    setHighlightedIndex(0)
  }, [normalizedQuery])

  const activeGroup = useMemo(
    () => groups.find((group) => group.id === activeParentId) ?? null,
    [groups, activeParentId],
  )

  const selectSpecialty = (item: ServiceSpecialtyItem) => {
    onChange(item.id, item)
    setActiveParentId(item.parentId)
    setQuery('')
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearching || !searchMatches.length) {
      if (event.key === 'Escape' && query) {
        event.preventDefault()
        setQuery('')
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlightedIndex((index) => (index + 1) % searchMatches.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlightedIndex((index) => (index - 1 + searchMatches.length) % searchMatches.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = searchMatches[highlightedIndex]
      if (chosen) selectSpecialty(chosen)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setQuery('')
    }
  }

  const SelectedIcon = selectedItem
    ? getTrainingIcon(selectedItem.name, selectedItem.parentSlug, selectedItem.iconKey)
    : null

  return (
    <div className={`specialty-picker ${error ? 'has-error' : ''}`}>
      <div className="specialty-picker-head">
        <label htmlFor={inputId} className="specialty-picker-label">
          Categoría y especialidad
        </label>
        <span className="specialty-picker-hint">
          Escribe para buscar o elige primero una categoría.
        </span>
      </div>

      {selectedItem ? (
        <div className="specialty-selected-pill" aria-live="polite">
          <span className="specialty-selected-icon" aria-hidden="true">
            {SelectedIcon && <SelectedIcon />}
          </span>
          <span className="specialty-selected-copy">
            <small>{selectedItem.parentName}</small>
            <strong>{selectedItem.name}</strong>
          </span>
          <button
            type="button"
            className="specialty-clear-btn"
            onClick={() => {
              onChange('', null)
              inputRef.current?.focus()
            }}
            aria-label={`Quitar especialidad ${selectedItem.name}`}
          >
            <X aria-hidden="true" /> Cambiar
          </button>
        </div>
      ) : value && fallbackLabel ? (
        <div className="specialty-selected-pill" aria-live="polite">
          <span className="specialty-selected-copy">
            <small>Especialidad actual</small>
            <strong>{fallbackLabel}</strong>
          </span>
          <button
            type="button"
            className="specialty-clear-btn"
            onClick={() => {
              onChange('', null)
              inputRef.current?.focus()
            }}
          >
            <X aria-hidden="true" /> Cambiar
          </button>
        </div>
      ) : null}

      <div className="specialty-search-shell">
        <Search className="specialty-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isSearching}
          aria-controls={listboxId}
          aria-activedescendant={
            isSearching && searchMatches[highlightedIndex]
              ? `${listboxId}-opt-${searchMatches[highlightedIndex].id}`
              : undefined
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Buscar especialidad (ej. Boxeo, Yoga, Running…)"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            className="specialty-search-clear"
            onClick={() => {
              setQuery('')
              inputRef.current?.focus()
            }}
            aria-label="Limpiar búsqueda de especialidad"
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>

      {isSearching ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Especialidades coincidentes"
          className="specialty-search-results"
        >
          {searchMatches.length > 0 ? (
            searchMatches.map((item, index) => {
              const Icon = getTrainingIcon(item.name, item.parentSlug, item.iconKey)
              const isSelected = item.id === value
              const isHighlighted = index === highlightedIndex
              return (
                <button
                  type="button"
                  key={item.id}
                  id={`${listboxId}-opt-${item.id}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`specialty-result-row ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onClick={() => selectSpecialty(item)}
                >
                  <span className="specialty-result-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="specialty-result-copy">
                    <strong>{item.name}</strong>
                    <small>{item.parentName}</small>
                  </span>
                  {isSelected ? (
                    <Check className="specialty-result-check" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="specialty-result-arrow" aria-hidden="true" />
                  )}
                </button>
              )
            })
          ) : (
            <div className="specialty-search-empty">
              <p>No encontramos especialidades para «{query.trim()}».</p>
              <button
                type="button"
                className="text-button visible-text-button"
                onClick={() => setQuery('')}
              >
                Ver todas las categorías
              </button>
            </div>
          )}
        </div>
      ) : groups.length > 0 ? (
        <div className="specialty-browser">
          <div className="specialty-categories" role="tablist" aria-label="Categorías de entrenamiento">
            {groups.map((group) => {
              const CategoryIcon = getCategoryIcon(group.slug)
              const isActive = activeParentId === group.id
              const hasSelected = selectedItem?.parentId === group.id
              return (
                <button
                  type="button"
                  key={group.id}
                  role="tab"
                  aria-selected={isActive}
                  className={`specialty-category-chip ${isActive ? 'is-active' : ''} ${hasSelected ? 'has-selected' : ''}`}
                  onClick={() => setActiveParentId(isActive ? '' : group.id)}
                >
                  <CategoryIcon aria-hidden="true" />
                  <span>{group.name}</span>
                  <small>{group.subcategories.length}</small>
                </button>
              )
            })}
          </div>

          {activeGroup ? (
            <div
              className="specialty-subcategories"
              role="tabpanel"
              aria-label={`Especialidades de ${activeGroup.name}`}
            >
              <div className="specialty-subcategories-head">
                <strong>{activeGroup.name}</strong>
                <small>Elige una especialidad</small>
              </div>
              <div className="specialty-subcategory-grid">
                {activeGroup.subcategories.map((item) => {
                  const SubIcon = getTrainingIcon(item.name, item.parentSlug, item.iconKey)
                  const isSelected = item.id === value
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`specialty-sub-chip ${isSelected ? 'is-selected' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => selectSpecialty(item)}
                    >
                      <SubIcon aria-hidden="true" />
                      <span>{item.name}</span>
                      {isSelected && <Check className="specialty-sub-check" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            <p className="specialty-browser-prompt">
              Selecciona una categoría para desplegar sus especialidades, o usa el buscador de arriba.
            </p>
          )}
        </div>
      ) : (
        <p className="specialty-browser-prompt">No hay especialidades activas disponibles en este momento.</p>
      )}

      {error && (
        <p className="specialty-picker-error">
          {error}
        </p>
      )}
    </div>
  )
}
