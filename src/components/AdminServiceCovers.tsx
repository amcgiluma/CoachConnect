import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, ImageOff, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { CoachAvatar } from './CoachAvatar'
import { getTrainingIcon } from './icons/trainingIcons'
import { Button } from './ui/button'
import './AdminServiceCovers.css'

export type AdminServiceCoverItem = {
  service_id: string
  service_name: string
  mode: string
  coach_id: string
  coach_name: string
  coach_avatar_url?: string | null
  discipline?: string | null
  icon_key?: string | null
  cover_url: string
  cover_thumb_url?: string | null
  cover_updated_at?: string | null
}

const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

function initialsOf(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase()
}

export function AdminServiceCovers() {
  const [items, setItems] = useState<AdminServiceCoverItem[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [reload, setReload] = useState(0)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<AdminServiceCoverItem[]>('/api/v1/admin/service-covers', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(setItems)
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las portadas.')
        }
      })
    return () => controller.abort()
  }, [reload])

  const filtered = useMemo(() => {
    if (!items) return []
    const needle = query.trim().toLocaleLowerCase('es')
    if (!needle) return items
    return items.filter((item) =>
      `${item.service_name} ${item.coach_name} ${item.discipline || ''}`.toLocaleLowerCase('es').includes(needle),
    )
  }, [items, query])

  const confirmRemove = async (item: AdminServiceCoverItem) => {
    setBusyId(item.service_id)
    try {
      const trimmedReason = reason.trim()
      await api(`/api/v1/admin/services/${item.service_id}/cover`, {
        method: 'DELETE',
        body: JSON.stringify(trimmedReason ? { reason: trimmedReason } : {}),
      })
      setItems((current) => (current ? current.filter((row) => row.service_id !== item.service_id) : current))
      setRemovingId(null)
      setReason('')
      toast.success('Portada retirada')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo retirar la portada.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="admin-covers" aria-labelledby="admin-covers-title">
      <header className="admin-covers-head">
        <div className="admin-covers-title">
          <h2 id="admin-covers-title">Portadas publicadas</h2>
          {items && <span className="admin-covers-count">{items.length}</span>}
        </div>
        <div className="admin-covers-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Buscar portadas por entrenador o entrenamiento"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Entrenador o servicio…"
          />
          {query && (
            <button type="button" aria-label="Limpiar búsqueda" onClick={() => setQuery('')}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="admin-covers-error" role="alert">
          <p>{error}</p>
          <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
            Reintentar
          </Button>
        </div>
      )}

      {!items && !error && <p role="status">Cargando portadas…</p>}

      {items && items.length === 0 && (
        <div className="admin-covers-empty">
          <ImageOff aria-hidden="true" />
          <strong>Sin portadas propias</strong>
          <p>Las portadas que suban los entrenadores aparecerán aquí.</p>
        </div>
      )}

      {items && items.length > 0 && filtered.length === 0 && (
        <div className="admin-covers-empty">
          <strong>Sin coincidencias</strong>
          <Button variant="outline" onClick={() => setQuery('')}>
            Mostrar todas
          </Button>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="admin-covers-grid">
          {filtered.map((item) => {
            const Icon = getTrainingIcon(item.discipline || item.service_name, undefined, item.icon_key)
            const isConfirming = removingId === item.service_id
            const isBusy = busyId === item.service_id
            return (
              <article className="admin-cover-card" key={item.service_id}>
                <a
                  href={item.cover_url}
                  target="_blank"
                  rel="noreferrer"
                  className="admin-cover-media"
                  aria-label={`Abrir portada de ${item.service_name} en tamaño completo`}
                >
                  <img
                    src={item.cover_thumb_url || item.cover_url}
                    alt={item.service_name}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="admin-cover-open" aria-hidden="true">
                    <ExternalLink />
                  </span>
                </a>

                <div className="admin-cover-body">
                  <div className="admin-cover-service">
                    <Icon aria-hidden="true" />
                    <h3>{item.service_name}</h3>
                  </div>

                  <div className="admin-cover-meta">
                    <div className="admin-cover-coach">
                      <CoachAvatar
                        coach={{
                          name: item.coach_name,
                          initials: initialsOf(item.coach_name),
                          avatarUrl: item.coach_avatar_url || undefined,
                        }}
                        className="admin-cover-avatar"
                      />
                      <span>{item.coach_name}</span>
                    </div>
                    {item.cover_updated_at && (
                      <time dateTime={item.cover_updated_at}>
                        {dateFormat.format(new Date(item.cover_updated_at))}
                      </time>
                    )}
                  </div>

                  {isConfirming ? (
                    <form
                      className="admin-cover-confirm"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void confirmRemove(item)
                      }}
                    >
                      <label>
                        <span>Motivo (opcional)</span>
                        <input
                          type="text"
                          maxLength={300}
                          value={reason}
                          disabled={isBusy}
                          onChange={(event) => setReason(event.target.value)}
                          placeholder="Ej. Contenido ajeno al servicio"
                        />
                      </label>
                      <div className="admin-cover-confirm-actions">
                        <button type="submit" className="admin-cover-danger-btn" disabled={isBusy}>
                          {isBusy ? 'Retirando…' : 'Confirmar retirada'}
                        </button>
                        <button
                          type="button"
                          className="admin-cover-cancel-btn"
                          disabled={isBusy}
                          onClick={() => {
                            setRemovingId(null)
                            setReason('')
                          }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="admin-cover-actions">
                      <button
                        type="button"
                        className="admin-cover-remove-btn"
                        onClick={() => {
                          setRemovingId(item.service_id)
                          setReason('')
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                        Retirar portada
                      </button>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
