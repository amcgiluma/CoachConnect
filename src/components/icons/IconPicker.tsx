import { useId, useMemo, useState } from 'react'
import { Search, Sparkles, X } from 'lucide-react'
import {
  iconCatalogById,
  iconCatalogGroupLabels,
  searchIconCatalog,
  type IconCatalogGroup,
} from './iconCatalog'
import './IconPicker.css'

type IconPickerProps = {
  value: string
  onChange: (nextIconKey: string) => void
  label?: string
  allowAuto?: boolean
  autoLabel?: string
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
  allowedGroups,
  defaultOpen = false,
  radioName,
  disabled = false,
}: IconPickerProps) {
  const generatedName = useId()
  const inputName = radioName || `icon-picker-${generatedName}`
  const searchId = `${inputName}-search`
  const [query, setQuery] = useState('')
  const [activeGroup, setActiveGroup] = useState<IconCatalogGroup | 'all'>('all')

  const availableGroups = useMemo<IconCatalogGroup[]>(
    () =>
      allowedGroups?.length
        ? allowedGroups
        : ['disciplines', 'sports', 'wellness', 'badges', 'ranks'],
    [allowedGroups],
  )

  const filteredIcons = useMemo(() => {
    const groupsToSearch = activeGroup === 'all' ? availableGroups : [activeGroup]
    return searchIconCatalog(query, groupsToSearch)
  }, [activeGroup, availableGroups, query])

  const selectedItem = value ? iconCatalogById.get(value) : null
  const SelectedIcon = selectedItem?.icon ?? Sparkles

  return (
    <details className="icon-picker" open={defaultOpen || undefined}>
      <summary className="icon-picker-summary">
        <span className="icon-picker-summary-label">{label}</span>
        <span className="icon-picker-summary-value">
          <SelectedIcon className="icon-picker-preview-svg" aria-hidden="true" />
          <span>{selectedItem ? selectedItem.name : autoLabel}</span>
        </span>
      </summary>

      <div className="icon-picker-body">
        <div className="icon-picker-controls">
          <div className="icon-picker-search">
            <Search aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              value={query}
              disabled={disabled}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar icono (ej. boxeo, yoga, corona, estrella…)"
              aria-label={`Buscar ${label.toLowerCase()}`}
            />
            {query && (
              <button
                type="button"
                className="icon-picker-clear"
                aria-label="Limpiar búsqueda de iconos"
                onClick={() => setQuery('')}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>

          {availableGroups.length > 1 && (
            <div className="icon-picker-groups" role="group" aria-label="Filtrar iconos por categoría">
              <button
                type="button"
                className={activeGroup === 'all' ? 'is-active' : ''}
                aria-pressed={activeGroup === 'all'}
                disabled={disabled}
                onClick={() => setActiveGroup('all')}
              >
                Todos
              </button>
              {availableGroups.map((group) => (
                <button
                  type="button"
                  key={group}
                  className={activeGroup === group ? 'is-active' : ''}
                  aria-pressed={activeGroup === group}
                  disabled={disabled}
                  onClick={() => setActiveGroup(group)}
                >
                  {iconCatalogGroupLabels[group]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="icon-picker-grid" role="radiogroup" aria-label="Iconos disponibles">
          {allowAuto && !query.trim() && activeGroup === 'all' && (
            <label className={`icon-picker-option${!value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={inputName}
                value=""
                checked={!value}
                disabled={disabled}
                onChange={() => onChange('')}
              />
              <Sparkles aria-hidden="true" />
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

        {!filteredIcons.length && (
          <p className="icon-picker-empty" role="status">
            No hay iconos que coincidan con «{query.trim()}».
          </p>
        )}
      </div>
    </details>
  )
}
