import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, FileCheck2, Video } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '../lib/api'
import { Button } from './ui/button'

const pageSize = 25
const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

export const verificationLabels: Record<string, string> = {
  draft: 'Sin enviar',
  credentials_submitted: 'Pendiente',
  under_review: 'En revisión',
  verified: 'Válido',
  rejected: 'Cambios solicitados',
  suspended: 'Suspendido',
}

type QueueItem = {
  coach_id: string
  display_name: string
  submitted_at: string | null
  verification_status: string
  credential_pending: boolean
  video_pending: boolean
}

type ValidationQueue = { items: QueueItem[]; total: number }

type Submission = {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string | null
  reviewed_at: string | null
  review_note: string | null
  reviewer: { display_name: string } | null
}

type CoachValidation = {
  display_name: string
  verification_status: string
  verification_note: string | null
  credentials: (Submission & { title: string })[]
  videos: (Submission & { current: boolean })[]
}

type VerificationChange = (id: string, status: string, note: string | null) => void

function SubmissionDate({ date }: { date: string | null }) {
  return date ? <time dateTime={date}>{dateFormat.format(new Date(date))}</time> : <>Fecha desconocida</>
}

export function AdminValidationQueue({ page, onPageChange }: { page: number; onPageChange: (page: number) => void }) {
  const [queue, setQueue] = useState<ValidationQueue | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setQueue(null)
    setError('')
    api<ValidationQueue>(`/api/v1/admin/validations?limit=${pageSize}&offset=${(page - 1) * pageSize}`, { signal: controller.signal, cache: 'no-store' })
      .then(setQueue)
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [page, reload])

  const lastPage = Math.max(1, Math.ceil((queue?.total ?? 0) / pageSize))
  useEffect(() => {
    if (queue && page > lastPage) onPageChange(lastPage)
  }, [queue, page, lastPage, onPageChange])

  return (
    <section className="admin-validation" aria-labelledby="admin-validation-title">
      <div className="admin-validation-heading">
        <h2 id="admin-validation-title">Solicitudes de validación</h2>
        {queue && <p role="status">{queue.total === 1 ? '1 entrenador pendiente' : `${queue.total} entrenadores pendientes`}</p>}
      </div>
      {error && <div role="alert" className="admin-validation-error"><p>{error}</p><Button variant="outline" onClick={() => setReload((count) => count + 1)}>Reintentar</Button></div>}
      {!queue && !error && <p role="status">Cargando solicitudes…</p>}
      {queue?.total === 0 && <p className="admin-validation-empty">No hay solicitudes pendientes de revisión.</p>}
      {!!queue?.items.length && (
        <ul className="admin-validation-queue">
          {queue.items.map((item) => (
            <li key={item.coach_id}>
              <div>
                <Link to={`/admin?coach=${item.coach_id}&page=${page}`}>{item.display_name}<ArrowRight aria-hidden="true" /></Link>
                <p><SubmissionDate date={item.submitted_at} /></p>
              </div>
              <div className="admin-validation-badges">
                {item.credential_pending && <span className="status-pill status-credentials_submitted">Acreditación pendiente</span>}
                {item.video_pending && <span className="status-pill status-credentials_submitted">Vídeo pendiente</span>}
                {item.verification_status === 'suspended' && <span className="status-pill status-suspended">Perfil suspendido</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {queue && lastPage > 1 && <nav className="admin-validation-pagination" aria-label="Páginas de validaciones">
        <Button variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Anterior</Button>
        <span>Página {page} de {lastPage}</span>
        <Button variant="outline" disabled={page >= lastPage} onClick={() => onPageChange(page + 1)}>Siguiente</Button>
      </nav>}
    </section>
  )
}

async function openSubmission(path: string) {
  const tab = window.open('about:blank', '_blank')
  if (!tab) {
    toast.error('Permite las ventanas emergentes para abrir el archivo.')
    return
  }
  tab.opener = null
  try {
    const { url } = await api<{ url: string }>(path, { cache: 'no-store' })
    tab.location.replace(url)
  } catch (error) {
    tab.close()
    toast.error(error instanceof Error ? error.message : 'No se pudo abrir el archivo')
  }
}

function ReviewSubmission({ item, kind, title, current = true, onReview }: {
  item: Submission
  kind: 'credential' | 'video'
  title: string
  current?: boolean
  onReview: (decision: 'approved' | 'rejected', note: string) => Promise<void>
}) {
  const [requestChanges, setRequestChanges] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const downloadPath = kind === 'credential' ? 'credentials' : 'video-submissions'
  const Icon = kind === 'credential' ? FileCheck2 : Video
  const canReview = current && item.status === 'pending'
  const actionGroup = useRef<HTMLDivElement>(null)
  const reasonField = useRef<HTMLTextAreaElement>(null)
  const statusLabel = useRef<HTMLSpanElement>(null)
  const substituted = (!current && item.status === 'pending') || (
    !item.reviewer && item.review_note === 'Sustituido por un nuevo documento enviado por el entrenador'
  )
  const labels = { approved: 'Aprobado', rejected: 'Cambios solicitados', pending: 'Pendiente' }

  useEffect(() => {
    if (requestChanges) reasonField.current?.focus()
  }, [requestChanges])

  const cancelChanges = () => {
    setRequestChanges(false)
    setError('')
    requestAnimationFrame(() => actionGroup.current?.querySelector<HTMLButtonElement>('[data-request-changes]')?.focus())
  }

  const review = async (decision: 'approved' | 'rejected', reason = '') => {
    setBusy(true)
    setError('')
    try {
      await onReview(decision, reason)
      setRequestChanges(false)
      setNote('')
      statusLabel.current?.focus()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la revisión')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="admin-submission">
      <div className="admin-submission-header">
        <div><Icon aria-hidden="true" /><strong>{title}</strong></div>
        <span ref={statusLabel} tabIndex={-1} className={`status-pill status-${item.status === 'approved' ? 'verified' : item.status === 'rejected' ? 'rejected' : 'credentials_submitted'}`}>{substituted ? 'Sustituido' : labels[item.status]}</span>
      </div>
      <p>{item.created_at ? <>Enviado el <SubmissionDate date={item.created_at} /></> : 'Fecha de envío desconocida'}</p>
      {item.reviewed_at && <p>{substituted ? 'Sustituido el' : 'Revisado el'} <SubmissionDate date={item.reviewed_at} />{item.reviewer && <> por {item.reviewer.display_name}</>}</p>}
      {item.review_note && <p>{item.review_note}</p>}
      <div className="admin-submission-actions" ref={actionGroup}>
        <Button variant="outline" onClick={() => void openSubmission(`/api/v1/admin/${downloadPath}/${item.id}/download`)}>Abrir {kind === 'credential' ? 'acreditación' : 'vídeo'}</Button>
        {canReview && !requestChanges && <>
          <Button onClick={() => void review('approved')} disabled={busy}>{busy ? 'Guardando…' : 'Aprobar'}</Button>
          <Button data-request-changes variant="outline" onClick={() => setRequestChanges(true)} disabled={busy}>Pedir cambios</Button>
        </>}
      </div>
      {canReview && requestChanges && <form className="admin-review-form" onSubmit={(event: FormEvent) => { event.preventDefault(); if (note.trim()) void review('rejected', note.trim()) }}>
        <label>
          Indica al entrenador qué debe corregir
          <textarea ref={reasonField} name="review-note" value={note} onChange={(event) => setNote(event.target.value)} required rows={3} maxLength={1000} disabled={busy} />
        </label>
        <div className="admin-submission-actions">
          <Button type="submit" disabled={busy || !note.trim()}>{busy ? 'Enviando…' : 'Enviar solicitud de cambios'}</Button>
          <Button type="button" variant="outline" onClick={cancelChanges} disabled={busy}>Cancelar</Button>
        </div>
      </form>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </li>
  )
}

export function AdminCoachValidation({ coachId, backTo, fromUsers, onVerificationChange }: {
  coachId: string
  backTo: string
  fromUsers: boolean
  onVerificationChange: VerificationChange
}) {
  const [data, setData] = useState<CoachValidation | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const path = `/api/v1/admin/coaches/${encodeURIComponent(coachId)}`
  const loadPath = `${path}/validation`

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<CoachValidation>(loadPath, { signal: controller.signal, cache: 'no-store' })
      .then(setData)
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message) })
    return () => controller.abort()
  }, [loadPath, reload])

  const review = async (kind: 'credential' | 'video', submissionId: string, decision: 'approved' | 'rejected', note: string) => {
    const status = kind === 'credential' && decision === 'approved' ? 'verified' : decision
    const reviewPath = kind === 'credential' ? `${path}/verification` : `/api/v1/admin/videos/${encodeURIComponent(coachId)}`
    try {
      const updated = await api<{ verification_status: string; verification_note: string | null }>(reviewPath, {
        method: 'PATCH',
        body: JSON.stringify({ status, note, submission_id: submissionId }),
      })
      if (kind === 'credential') onVerificationChange(coachId, updated.verification_status, updated.verification_note)
      setData((current) => current && {
        ...current,
        ...(kind === 'credential' ? { verification_status: updated.verification_status, verification_note: updated.verification_note } : {}),
        credentials: current.credentials.map((item) => kind === 'credential' && item.id === submissionId ? { ...item, status: decision, review_note: note } : item),
        videos: current.videos.map((item) => kind === 'video' && item.id === submissionId ? { ...item, status: decision, review_note: note } : item),
      })
      setReload((count) => count + 1)
      toast.success(decision === 'approved' ? 'Revisión guardada' : 'Solicitud de cambios enviada')
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) setReload((count) => count + 1)
      throw cause
    }
  }

  return (
    <section className="admin-validation" aria-labelledby="coach-validation-title">
      <Link to={backTo} className="admin-validation-back"><ArrowLeft aria-hidden="true" />{fromUsers ? 'Volver a usuarios' : 'Volver a solicitudes'}</Link>
      <div className="admin-validation-heading">
        <h2 id="coach-validation-title">{data?.display_name || 'Ficha de validación'}</h2>
        {data && <span className={`status-pill status-${data.verification_status}`}>{verificationLabels[data.verification_status] || data.verification_status}</span>}
      </div>
      {error && <div className="admin-validation-error" role="alert"><p>{error}</p><Button variant="outline" onClick={() => setReload((count) => count + 1)}>Reintentar</Button></div>}
      {!data && !error && <p role="status">Cargando ficha…</p>}
      {data && <>
        {data.verification_status === 'suspended' && data.verification_note && <p>{data.verification_note}</p>}
        <div className="admin-validation-files">
          <section aria-labelledby="coach-credentials-title">
            <h3 id="coach-credentials-title">Acreditación profesional</h3>
            {data.credentials.length ? (
              <ul>{data.credentials.map((item) => <ReviewSubmission key={item.id} kind="credential" item={item} title={item.title} onReview={(decision, note) => review('credential', item.id, decision, note)} />)}</ul>
            ) : <p className="admin-validation-empty">El entrenador aún no ha enviado una acreditación.</p>}
          </section>
          <section aria-labelledby="coach-videos-title">
            <h3 id="coach-videos-title">Vídeo promocional opcional</h3>
            {data.videos.length ? (
              <ul>{data.videos.map((item) => <ReviewSubmission key={item.id} kind="video" item={item} title={item.current ? 'Vídeo actual' : 'Vídeo anterior'} current={item.current} onReview={(decision, note) => review('video', item.id, decision, note)} />)}</ul>
            ) : <p className="admin-validation-empty">El entrenador aún no ha enviado un vídeo.</p>}
          </section>
        </div>
      </>}
    </section>
  )
}
