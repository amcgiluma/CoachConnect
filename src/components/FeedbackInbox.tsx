import { useEffect, useState } from 'react'
import { Reply } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { RecentList } from './RecentList'
import { Button } from './ui/button'

const statuses = { new: 'Nuevo', reviewing: 'En revisión', closed: 'Cerrado' } as const
type Status = keyof typeof statuses

type FeedbackItem = {
  id: number
  kind: 'problem' | 'suggestion'
  message: string
  contact_email: string | null
  author_id?: string | null
  author?: { display_name: string } | null
  reply?: string | null
  replied_at?: string | null
  status: Status
  linked_poll_id?: string | null
  created_at: string
}

type FeedbackPage = { cooldown_minutes: number; items: FeedbackItem[]; next_before: number | null }
const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

export function FeedbackInbox() {
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [filter, setFilter] = useState<Status | ''>('')
  const [expanded, setExpanded] = useState(false)
  const [moreError, setMoreError] = useState(false)
  const [page, setPage] = useState<FeedbackPage | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [savingId, setSavingId] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams()
    if (filter) params.set('status', filter)
    api<FeedbackPage>(`/api/v1/admin/product-feedback?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setPage(result) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [filter, attempt])

  const cursor = page?.next_before
  useEffect(() => {
    if (!expanded || cursor == null || moreError) return
    const controller = new AbortController()
    const params = new URLSearchParams({ before: String(cursor) })
    if (filter) params.set('status', filter)
    api<FeedbackPage>(`/api/v1/admin/product-feedback?${params}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        setPage(current => current && {
          ...current, items: [...current.items, ...result.items], next_before: result.next_before,
        })
      })
      .catch(() => { if (!controller.signal.aborted) setMoreError(true) })
    return () => controller.abort()
  }, [cursor, expanded, filter, moreError])

  const reload = () => {
    setPage(null)
    setExpanded(false)
    setError(false)
    setMoreError(false)
    setAttempt(value => value + 1)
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

  const replyTo = async (id: number) => {
    const reply = drafts[id]?.trim()
    if (!reply || savingId !== null) return
    setSavingId(id)
    try {
      const saved = await api<Pick<FeedbackItem, 'reply' | 'replied_at'>>(`/api/v1/admin/product-feedback/${id}/reply`, {
        method: 'POST', body: JSON.stringify({ reply }),
      })
      setPage(current => current && { ...current, items: current.items.map(item => item.id === id ? { ...item, ...saved } : item) })
      toast.success('Respuesta publicada en la cuenta del usuario')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo enviar la respuesta.')
    } finally { setSavingId(null) }
  }

  const saveCooldown = async (minutes: number) => {
    setSavingId(0)
    try {
      const saved = await api<{ cooldown_minutes: number }>('/api/v1/admin/feedback-settings', {
        method: 'PUT', body: JSON.stringify({ cooldown_minutes: minutes }),
      })
      setPage(current => current && { ...current, ...saved })
      toast.success('Tiempo de espera guardado')
    } catch { toast.error('No se pudo guardar el tiempo de espera.') }
    finally { setSavingId(null) }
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
              reload()
            }}
          >
            <option value="">Todos</option>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>
      {page && <details className="feedback-limit">
        <summary>Tiempo entre envíos por cuenta · {page.cooldown_minutes} min</summary>
        <form onSubmit={event => {
          event.preventDefault()
          void saveCooldown(Number(new FormData(event.currentTarget).get('minutes')))
        }}>
          <label>Minutos de espera<input name="minutes" type="number" min={1} max={10080} required defaultValue={page.cooldown_minutes} disabled={savingId !== null} /></label>
          <Button type="submit" disabled={savingId !== null}>Guardar</Button>
        </form>
      </details>}
      {error && (
        <div>
          <p role="alert">No se pudieron cargar los mensajes.</p>
          <Button type="button" variant="outline" onClick={reload}>Reintentar</Button>
        </div>
      )}
      {!page && !error && <p role="status">Cargando mensajes…</p>}
      {page?.items.length === 0 && cursor == null && <p role="status">No hay mensajes en esta vista.</p>}
      {page && (
        <RecentList className="feedback-inbox-list" items={page.items} label="todos los mensajes"
          hasMore={cursor != null} onExpand={setExpanded}>
          {(item) => (
            <article key={item.id} className="feedback-inbox-item">
              <div>
                <h3>{item.kind === 'problem' ? 'Problema' : 'Sugerencia'}</h3>
                <time dateTime={item.created_at}>{dateFormat.format(new Date(item.created_at))}</time>
                <p><strong>{item.author?.display_name || (item.author_id ? 'Cuenta registrada' : 'Envío antiguo sin cuenta vinculada')}</strong></p>
                <p>{item.message}</p>
                {item.kind === 'suggestion' && (
                  <p>
                    {item.linked_poll_id
                      ? <Link to="/admin?tab=voting">Ya convertida en votación comunitaria</Link>
                      : <Link to="/admin?tab=voting">Agrupar o pasar a votación comunitaria</Link>}
                  </p>
                )}
                {item.contact_email && (
                  <a href={`mailto:${encodeURIComponent(item.contact_email).replace('%40', '@')}`}>{!item.author_id && 'Responder por correo a '}{item.contact_email}</a>
                )}
                {!item.author_id && !item.contact_email && <p className="feedback-no-contact">Este envío no tiene cuenta ni correo de contacto.</p>}
                {item.reply ? <div className="feedback-response">
                  <strong>Respuesta enviada</strong>
                  {item.replied_at && <time dateTime={item.replied_at}>{dateFormat.format(new Date(item.replied_at))}</time>}
                  <p>{item.reply}</p>
                </div> : item.author_id && <details className="feedback-compose">
                  <summary><Reply size={16} aria-hidden="true" />Responder</summary>
                  <form onSubmit={event => { event.preventDefault(); void replyTo(item.id) }}>
                    <label>Respuesta para {item.author?.display_name || 'el usuario'}
                      <textarea required maxLength={2000} rows={3} value={drafts[item.id] ?? ''} disabled={savingId === item.id}
                        onChange={event => setDrafts({ ...drafts, [item.id]: event.target.value })} />
                    </label>
                    <small>La respuesta aparecerá en el apartado Feedback de su cuenta.</small>
                    <Button type="submit" disabled={savingId !== null || !drafts[item.id]?.trim()}>{savingId === item.id ? 'Guardando…' : 'Enviar respuesta'}</Button>
                  </form>
                </details>}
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
          )}
        </RecentList>
      )}
      {expanded && cursor != null && (moreError
        ? <Button type="button" variant="outline" onClick={() => setMoreError(false)}>Reintentar la carga de mensajes anteriores</Button>
        : <p role="status">Cargando mensajes anteriores…</p>)}
    </section>
  )
}
