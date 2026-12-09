import { useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search, Sparkles, X } from 'lucide-react'
import {
  iconCatalogById,
  iconCatalogGroupLabels,
  iconCatalogGroups,
  searchIconCatalog,
  type CatalogIcon,
  type IconCatalogGroup,
} from './iconCatalog'
import './IconPicker.css'

type IconPickerProps = {
  value: string
  onChange: (nextIconKey: string) => void
  label?: string
  allowAuto?: boolean
  autoLabel?: string
  autoIcon?: CatalogIcon
  allowedGroups?: IconCatalogGroup[]
  defaultOpen?: boolean
  radioName?: string
  disabled?: boolean
}

export function IconPicker({
  value,
  onChange,
  label = 'Icono',
  allowAuto = true,
  autoLabel = 'Automático',
  autoIcon: AutoIcon = Sparkles,
  allowedGroups,
  defaultOpen = false,
  radioName,
  disabled = false,
}: IconPickerProps) {
  const generatedName = useId()
  const inputName = radioName || `icon-picker-${generatedName}`
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [activeGroup, setActiveGroup] = useState<IconCatalogGroup | 'all'>('all')

  const availableGroups = allowedGroups?.length ? allowedGroups : iconCatalogGroups

  const filteredIcons = useMemo(() => {
    const groupsToSearch = activeGroup === 'all' ? availableGroups : [activeGroup]
    return searchIconCatalog(query, groupsToSearch)
  }, [activeGroup, availableGroups, query])

  const selectedItem = value ? iconCatalogById.get(value) : null
  const SelectedIcon = selectedItem?.icon ?? AutoIcon
  const showAutoOption = allowAuto && !query.trim() && activeGroup === 'all'

  return (
    <details className="icon-picker" open={defaultOpen || undefined}>
      <summary className="icon-picker-summary">
        <SelectedIcon className="icon-picker-preview-svg" aria-hidden="true" />
        <span className="icon-picker-summary-label">{label}</span>
        <span className="icon-picker-summary-value">
          {selectedItem?.name ?? (value ? 'Icono no disponible' : allowAuto ? autoLabel : 'Sin seleccionar')}
        </span>
        <ChevronDown className="icon-picker-chevron" aria-hidden="true" />
      </summary>

      <div className="icon-picker-body">
        <div className="icon-picker-controls">
          <div className="icon-picker-search">
            <Search aria-hidden="true" />
            <input
              ref={search}
              type="search"
              value={query}
              disabled={disabled}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault()
              }}
              placeholder="Buscar icono"
              aria-label={`Buscar ${label.toLowerCase()}`}
            />
            {query && (
              <button
                type="button"
                className="icon-picker-clear"
                aria-label="Limpiar búsqueda de iconos"
                disabled={disabled}
                onClick={() => {
                  setQuery('')
                  search.current?.focus()
                }}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>

          {availableGroups.length > 1 && (
            <select
              aria-label="Temática de los iconos"
              disabled={disabled}
              value={activeGroup}
              onChange={(event) => setActiveGroup(event.target.value as typeof activeGroup)}
            >
              <option value="all">Todas las temáticas</option>
              {availableGroups.map((group) => (
                <option key={group} value={group}>{iconCatalogGroupLabels[group]}</option>
              ))}
            </select>
          )}
        </div>

        <div className="icon-picker-grid" role="radiogroup" aria-label="Iconos disponibles">
          {showAutoOption && (
            <label className={`icon-picker-option${!value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={inputName}
                value=""
                checked={!value}
                disabled={disabled}
                onChange={() => onChange('')}
              />
              <AutoIcon aria-hidden="true" />
              <span>{autoLabel}</span>
            </label>
          )}
          {filteredIcons.map(({ id, name, icon: Icon }) => (
            <label className={`icon-picker-option${value === id ? ' is-selected' : ''}`} key={id}>
              <input
                type="radio"
                name={inputName}
                value={id}
                checked={value === id}
                disabled={disabled}
                onChange={() => onChange(id)}
              />
              <Icon aria-hidden="true" />
              <span>{name}</span>
            </label>
          ))}
        </div>

        {!showAutoOption && !filteredIcons.length && (
          <div className="icon-picker-empty">
            <p role="status">No se han encontrado iconos.</p>
            <button
              type="button"
              className="text-button visible-text-button"
              disabled={disabled}
              onClick={() => {
                setQuery('')
                setActiveGroup('all')
                search.current?.focus()
              }}
            >
              Ver todos los iconos
            </button>
          </div>
        )}
      </div>
    </details>
  )
}
