import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { Button } from './ui/button'

const statuses = { new: 'Nuevo', reviewing: 'En revisión', closed: 'Cerrado' } as const
type Status = keyof typeof statuses

type FeedbackItem = {
  id: number
  kind: 'problem' | 'suggestion'
  message: string
  contact_email: string | null
  status: Status
  linked_poll_id?: string | null
  created_at: string
}

type FeedbackPage = { items: FeedbackItem[]; next_before: number | null }
const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

export function FeedbackInbox() {
  const [filter, setFilter] = useState<Status | ''>('')
  const [before, setBefore] = useState<number | null>(null)
  const [page, setPage] = useState<FeedbackPage | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [savingId, setSavingId] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams()
    if (filter) params.set('status', filter)
    if (before !== null) params.set('before', String(before))
    api<FeedbackPage>(`/api/v1/admin/product-feedback?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setPage(result) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [filter, before, attempt])

  const goToPage = (cursor: number | null) => {
    setPage(null)
    setError(false)
    setBefore(cursor)
    setAttempt((value) => value + 1)
  }

  const updateStatus = async (id: number, status: Status) => {
    setSavingId(id)
    try {
      const saved = await api<Pick<FeedbackItem, 'status'>>(`/api/v1/admin/product-feedback/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setPage((current) => current && {
        ...current,
        items: current.items
          .map((item) => item.id === id ? { ...item, status: saved.status } : item)
          .filter((item) => !filter || item.status === filter),
      })
      toast.success('Estado guardado')
    } catch {
      toast.error('No se pudo cambiar el estado. Inténtalo de nuevo.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <section className="feedback-inbox" aria-labelledby="feedback-inbox-title">
      <header>
        <h2 id="feedback-inbox-title">Feedback</h2>
        <label>
          Filtrar por estado
          <select
            value={filter}
            disabled={savingId !== null}
            onChange={(event) => {
              setFilter(event.target.value as Status | '')
              goToPage(null)
            }}
          >
            <option value="">Todos</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>
      {error && (
        <div>
          <p role="alert">No se pudieron cargar los mensajes.</p>
          <Button type="button" variant="outline" onClick={() => goToPage(before)}>Reintentar</Button>
        </div>
      )}
      {!page && !error && <p role="status">Cargando mensajes…</p>}
      {page?.items.length === 0 && <p role="status">No hay mensajes en esta vista.</p>}
      {page && (
        <div className="feedback-inbox-list">
          {page.items.map((item) => (
            <article key={item.id} className="feedback-inbox-item">
              <div>
                <h3>{item.kind === 'problem' ? 'Problema' : 'Sugerencia'}</h3>
                <time dateTime={item.created_at}>{dateFormat.format(new Date(item.created_at))}</time>
                <p>{item.message}</p>
                {item.kind === 'suggestion' && (
                  <p>
                    {item.linked_poll_id
                      ? <Link to="/admin?tab=voting">Ya convertida en votación comunitaria</Link>
                      : <Link to="/admin?tab=voting">Agrupar o pasar a votación comunitaria</Link>}
                  </p>
                )}
                {item.contact_email && (
                  <a href={`mailto:${encodeURIComponent(item.contact_email).replace('%40', '@')}`}>{item.contact_email}</a>
                )}
              </div>
              <label>
                Estado
                <select
                  aria-label={`Estado del mensaje ${item.id}`}
                  value={item.status}
                  disabled={savingId !== null}
                  onChange={(event) => void updateStatus(item.id, event.target.value as Status)}
                >
                  {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </article>
          ))}
        </div>
      )}
      <div className="feedback-inbox-pages">
        {before !== null && <Button type="button" variant="outline" disabled={savingId !== null} onClick={() => goToPage(null)}>Más recientes</Button>}
        {page?.next_before != null && <Button type="button" variant="outline" disabled={savingId !== null} onClick={() => goToPage(page.next_before)}>Más antiguos</Button>}
      </div>
    </section>
  )
}
