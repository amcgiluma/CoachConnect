import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  CheckCircle2,
  LoaderCircle,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Rocket,
  Trash2,
  Vote,
  XCircle,
} from 'lucide-react'
import { api } from '../lib/api'
import { AnimatedVoteBar } from './StatsVisualKit'
import type { CommunityPoll, CommunityProposal } from './CommunityVotingPanel'
import './AdminVoting.css'

type FeedbackSuggestion = {
  id: number
  kind: 'suggestion'
  message: string
  contact_email: string | null
  status: string
  linked_poll_id: string | null
  created_at: string
}

type AdminVotingOverview = {
  polls: CommunityPoll[]
  proposals: CommunityProposal[]
  feedback_suggestions: FeedbackSuggestion[]
}

const statusLabels: Record<CommunityPoll['status'], string> = {
  draft: 'Borrador',
  open: 'Abierta',
  closed: 'Cerrada',
  implemented: 'Implementada',
}

const proposalLabels: Record<CommunityProposal['status'], string> = {
  pending: 'Pendiente',
  approved_for_voting: 'Aprobada a votación',
  rejected: 'Descartada',
  implemented: 'Implementada',
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

export function AdminVoting() {
  const [data, setData] = useState<AdminVotingOverview | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [subTab, setSubTab] = useState<'polls' | 'proposals' | 'feedback'>('polls')
  const [busyId, setBusyId] = useState<string | null>(null)

  // New poll composer
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [pollType, setPollType] = useState<'multi_choice' | 'yes_no'>('multi_choice')
  const [categoryTag, setCategoryTag] = useState('Producto')
  const [status, setStatus] = useState<'open' | 'draft'>('open')
  const [closesAt, setClosesAt] = useState('')
  const [options, setOptions] = useState<Array<{ label: string; description: string }>>([
    { label: '', description: '' },
    { label: '', description: '' },
  ])
  const [creating, setCreating] = useState(false)

  // Proposal moderation notes
  const [notes, setNotes] = useState<Record<string, string>>({})

  // Feedback grouping into poll
  const [selectedFeedbackIds, setSelectedFeedbackIds] = useState<number[]>([])
  const [fbTitle, setFbTitle] = useState('')
  const [fbDescription, setFbDescription] = useState('')
  const [fbPollType, setFbPollType] = useState<'yes_no' | 'multi_choice'>('yes_no')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api<AdminVotingOverview>('/api/v1/admin/voting', { cache: 'no-store' })
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la gestión de votaciones')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const handleCreatePoll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanOptions =
      pollType === 'yes_no'
        ? undefined
        : options
            .map((o) => ({ label: o.label.trim(), description: o.description.trim() }))
            .filter((o) => o.label.length > 0)

    if (pollType === 'multi_choice' && (!cleanOptions || cleanOptions.length < 2)) {
      toast.error('Añade al menos 2 opciones para una votación de elección múltiple.')
      return
    }

    setCreating(true)
    try {
      const created = await api<CommunityPoll>('/api/v1/admin/voting/polls', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          poll_type: pollType,
          status,
          category_tag: categoryTag,
          closes_at: closesAt ? new Date(`${closesAt}T23:59:59Z`).toISOString() : null,
          options: cleanOptions,
        }),
      })
      setData((prev) => (prev ? { ...prev, polls: [created, ...prev.polls] } : prev))
      setTitle('')
      setDescription('')
      setClosesAt('')
      setOptions([
        { label: '', description: '' },
        { label: '', description: '' },
      ])
      toast.success('Votación creada')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear la votación')
    } finally {
      setCreating(false)
    }
  }

  const updatePollStatus = async (pollId: string, nextStatus: CommunityPoll['status']) => {
    setBusyId(pollId)
    try {
      const updated = await api<CommunityPoll>(`/api/v1/admin/voting/polls/${pollId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })
      setData((prev) =>
        prev
          ? { ...prev, polls: prev.polls.map((p) => (p.id === pollId ? updated : p)) }
          : prev,
      )
      toast.success(`Votación marcada como ${statusLabels[nextStatus].toLowerCase()}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar la votación')
    } finally {
      setBusyId(null)
    }
  }

  const deletePoll = async (pollId: string) => {
    setBusyId(pollId)
    try {
      await api(`/api/v1/admin/voting/polls/${pollId}`, { method: 'DELETE' })
      setData((prev) =>
        prev ? { ...prev, polls: prev.polls.filter((p) => p.id !== pollId) } : prev,
      )
      toast.success('Votación eliminada')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo eliminar la votación')
    } finally {
      setBusyId(null)
    }
  }

  const moderateProposal = async (
    proposal: CommunityProposal,
    nextStatus: CommunityProposal['status'],
    createPoll = false,
  ) => {
    setBusyId(proposal.id)
    try {
      const res = await api<{ proposal: CommunityProposal; poll: CommunityPoll | null }>(
        `/api/v1/admin/voting/proposals/${proposal.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: nextStatus,
            admin_note: notes[proposal.id] ?? proposal.admin_note ?? '',
            create_poll: createPoll,
            poll_type: 'yes_no',
          }),
        },
      )
      setData((prev) =>
        prev
          ? {
              ...prev,
              proposals: prev.proposals.map((p) => (p.id === proposal.id ? res.proposal : p)),
              polls: res.poll ? [res.poll, ...prev.polls] : prev.polls,
            }
          : prev,
      )
      toast.success(
        createPoll && res.poll
          ? 'Propuesta aprobada y publicada como votación Sí / No'
          : 'Estado de la propuesta actualizado',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo moderar la propuesta')
    } finally {
      setBusyId(null)
    }
  }

  const promoteFeedbackGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedFeedbackIds.length || !fbTitle.trim()) {
      toast.error('Selecciona al menos una sugerencia de Feedback e indica un título.')
      return
    }
    setBusyId('feedback-promote')
    try {
      const created = await api<CommunityPoll>('/api/v1/admin/voting/polls', {
        method: 'POST',
        body: JSON.stringify({
          title: fbTitle.trim(),
          description: fbDescription.trim(),
          poll_type: fbPollType,
          status: 'open',
          category_tag: 'Feedback',
          source_feedback_ids: selectedFeedbackIds,
        }),
      })
      setData((prev) =>
        prev
          ? {
              ...prev,
              polls: [created, ...prev.polls],
              feedback_suggestions: prev.feedback_suggestions.map((fb) =>
                selectedFeedbackIds.includes(fb.id)
                  ? { ...fb, linked_poll_id: created.id, status: 'reviewing' }
                  : fb,
              ),
            }
          : prev,
      )
      setSelectedFeedbackIds([])
      setFbTitle('')
      setFbDescription('')
      toast.success('Sugerencias agrupadas y abiertas a votación comunitaria')
      setSubTab('polls')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo publicar la votación desde Feedback')
    } finally {
      setBusyId(null)
    }
  }

  if (loading && !data) {
    return (
      <section className="admin-voting" aria-labelledby="admin-voting-title">
        <div className="stats-state-box" role="status">
          <LoaderCircle className="spin" aria-hidden="true" /> Cargando votaciones…
        </div>
      </section>
    )
  }

  if (error || !data) {
    return (
      <section className="admin-voting" aria-labelledby="admin-voting-title">
        <div className="stats-state-box">
          <p role="alert">{error || 'No se pudo cargar la gestión de votaciones.'}</p>
          <button type="button" className="login-button" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" /> Reintentar
          </button>
        </div>
      </section>
    )
  }

  const pendingProposalsCount = data.proposals.filter((p) => p.status === 'pending').length
  const unlinkedFeedback = data.feedback_suggestions.filter((f) => !f.linked_poll_id)

  return (
    <section className="admin-voting" aria-labelledby="admin-voting-title">
      <header className="admin-voting-head">
        <div>
          <h2 id="admin-voting-title">Votaciones y propuestas comunitarias</h2>
          <p>
            Publica rondas de elección entre varias funcionalidades o consultas Sí / No, modera propuestas de Embajadores de élite y promueve sugerencias desde Feedback.
          </p>
        </div>
        <button type="button" className="rec-refresh-btn" aria-label="Actualizar" onClick={() => void load()}>
          <RefreshCw aria-hidden="true" />
        </button>
      </header>

      <nav className="rec-subtabs" role="tablist" aria-label="Gestión de votaciones">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'polls'}
          className={subTab === 'polls' ? 'is-active' : ''}
          onClick={() => setSubTab('polls')}
        >
          Votaciones <span className="rec-tab-count">{data.polls.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'proposals'}
          className={subTab === 'proposals' ? 'is-active' : ''}
          onClick={() => setSubTab('proposals')}
        >
          Propuestas recibidas <span className="rec-tab-count">{pendingProposalsCount} pendientes</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'feedback'}
          className={subTab === 'feedback' ? 'is-active' : ''}
          onClick={() => setSubTab('feedback')}
        >
          Desde Feedback <span className="rec-tab-count">{unlinkedFeedback.length}</span>
        </button>
      </nav>

      {subTab === 'polls' && (
        <div className="admin-voting-stage">
          <form className="admin-voting-composer" onSubmit={handleCreatePoll}>
            <header>
              <h3><Vote aria-hidden="true" /> Nueva votación</h3>
              <div className="admin-voting-type-switch" role="group" aria-label="Tipo de votación">
                <button
                  type="button"
                  className={pollType === 'multi_choice' ? 'is-active' : ''}
                  onClick={() => setPollType('multi_choice')}
                >
                  Elegir entre varias features
                </button>
                <button
                  type="button"
                  className={pollType === 'yes_no' ? 'is-active' : ''}
                  onClick={() => setPollType('yes_no')}
                >
                  Sí / No sobre una feature
                </button>
              </div>
            </header>

            <div className="admin-voting-grid">
              <label className="admin-voting-wide">
                <span>Pregunta o título</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder={
                    pollType === 'yes_no'
                      ? 'Ej. ¿Implementamos sincronización con Apple Watch?'
                      : 'Ej. ¿Cuál de estas funcionalidades priorizamos este mes?'
                  }
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label>
                <span>Área</span>
                <input
                  type="text"
                  maxLength={60}
                  value={categoryTag}
                  onChange={(e) => setCategoryTag(e.target.value)}
                />
              </label>

              <label>
                <span>Estado inicial</span>
                <select value={status} onChange={(e) => setStatus(e.target.value as 'open' | 'draft')}>
                  <option value="open">Publicar abierta</option>
                  <option value="draft">Guardar borrador</option>
                </select>
              </label>

              <label>
                <span>Fecha de cierre (opcional)</span>
                <input type="date" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
              </label>

              <label className="admin-voting-wide">
                <span>Contexto para los clientes</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder="Explica brevemente el alcance o por qué estamos valorando esta mejora…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>

            {pollType === 'multi_choice' ? (
              <div className="admin-voting-options-editor">
                <div className="admin-voting-options-head">
                  <strong>Opciones de la votación (2 a 8)</strong>
                  {options.length < 8 && (
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      onClick={() => setOptions((prev) => [...prev, { label: '', description: '' }])}
                    >
                      <Plus aria-hidden="true" /> Añadir opción
                    </button>
                  )}
                </div>
                {options.map((opt, idx) => (
                  <div className="admin-voting-option-row" key={idx}>
                    <input
                      type="text"
                      required
                      placeholder={`Opción ${idx + 1} (título)`}
                      value={opt.label}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                        )
                      }
                    />
                    <input
                      type="text"
                      placeholder="Descripción breve (opcional)"
                      value={opt.description}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item)),
                        )
                      }
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        className="admin-voting-icon-btn"
                        aria-label={`Eliminar opción ${idx + 1}`}
                        onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="admin-voting-yesno-hint">
                Se crearán automáticamente las opciones «Sí, quiero implementarla» y «No es prioritaria ahora».
              </p>
            )}

            <div className="admin-voting-submit-row">
              <button type="submit" className="button button-primary button-md" disabled={creating}>
                {creating ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                Crear votación
              </button>
            </div>
          </form>

          <div className="admin-voting-list">
            {data.polls.map((poll) => (
              <article className="admin-voting-poll-card" key={poll.id}>
                <header className="admin-voting-poll-head">
                  <div>
                    <div className="voting-detail-badges">
                      <span className={`voting-status-pill is-${poll.status}`}>{statusLabels[poll.status]}</span>
                      <span className="voting-type-tag">{poll.poll_type === 'yes_no' ? 'Sí / No' : 'Opción múltiple'}</span>
                      <span className="voting-cat-tag">{poll.category_tag}</span>
                    </div>
                    <h3>{poll.title}</h3>
                    {poll.description && <p>{poll.description}</p>}
                  </div>
                  <div className="admin-voting-poll-actions">
                    {poll.status !== 'open' && (
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busyId === poll.id}
                        onClick={() => void updatePollStatus(poll.id, 'open')}
                      >
                        Abrir
                      </button>
                    )}
                    {poll.status === 'open' && (
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busyId === poll.id}
                        onClick={() => void updatePollStatus(poll.id, 'closed')}
                      >
                        Cerrar
                      </button>
                    )}
                    {poll.status !== 'implemented' && (
                      <button
                        type="button"
                        className="button button-primary button-sm"
                        disabled={busyId === poll.id}
                        onClick={() => void updatePollStatus(poll.id, 'implemented')}
                      >
                        <Rocket aria-hidden="true" /> Implementada
                      </button>
                    )}
                    <button
                      type="button"
                      className="admin-voting-icon-btn is-danger"
                      aria-label={`Eliminar votación ${poll.title}`}
                      disabled={busyId === poll.id}
                      onClick={() => void deletePoll(poll.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                </header>

                <div className="voting-options-stack">
                  {poll.options.map((opt, idx) => (
                    <AnimatedVoteBar
                      key={opt.id}
                      label={opt.label}
                      description={opt.description}
                      percent={opt.share_percent}
                      weightedVotes={opt.weighted_votes}
                      rawVotes={opt.raw_votes}
                      selected={false}
                      leading={idx === 0 && poll.total_weighted_votes > 0}
                      interactive={false}
                    />
                  ))}
                </div>

                <footer className="voting-detail-foot">
                  <span>
                    <strong>{poll.total_weighted_votes}</strong> pts ponderados · {poll.total_voters}{' '}
                    {poll.total_voters === 1 ? 'participante' : 'participantes'}
                  </span>
                  {poll.created_at && <small>Creada el {dateFormatter.format(new Date(poll.created_at))}</small>}
                </footer>
              </article>
            ))}
          </div>
        </div>
      )}

      {subTab === 'proposals' && (
        <div className="admin-voting-stage">
          {data.proposals.length === 0 ? (
            <div className="svk-chart-empty" role="status">
              Todavía no hay propuestas enviadas por Embajadores de élite.
            </div>
          ) : (
            <div className="admin-voting-list">
              {data.proposals.map((prop) => (
                <article className="admin-voting-poll-card" key={prop.id}>
                  <header className="admin-voting-poll-head">
                    <div>
                      <div className="voting-detail-badges">
                        <span className={`voting-prop-pill is-${prop.status}`}>{proposalLabels[prop.status]}</span>
                        <span className="voting-cat-tag">{prop.category_tag}</span>
                      </div>
                      <h3>{prop.title}</h3>
                      <p>{prop.description}</p>
                      <small className="admin-voting-author">
                        Por {prop.author_name} · {dateFormatter.format(new Date(prop.created_at))}
                      </small>
                    </div>
                  </header>

                  <label className="admin-voting-note-field">
                    <span>Nota para el autor (opcional)</span>
                    <input
                      type="text"
                      maxLength={1000}
                      placeholder="Explica la decisión o cuándo saldrá a votación…"
                      value={notes[prop.id] ?? prop.admin_note ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [prop.id]: e.target.value }))}
                    />
                  </label>

                  <div className="admin-voting-proposal-actions">
                    {!prop.linked_poll_id && prop.status !== 'approved_for_voting' && (
                      <button
                        type="button"
                        className="button button-primary button-sm"
                        disabled={busyId === prop.id}
                        onClick={() => void moderateProposal(prop, 'approved_for_voting', true)}
                      >
                        <CheckCircle2 aria-hidden="true" /> Aprobar y abrir votación Sí / No
                      </button>
                    )}
                    {prop.status !== 'implemented' && (
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busyId === prop.id}
                        onClick={() => void moderateProposal(prop, 'implemented', false)}
                      >
                        <Rocket aria-hidden="true" /> Marcar implementada
                      </button>
                    )}
                    {prop.status !== 'rejected' && (
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busyId === prop.id}
                        onClick={() => void moderateProposal(prop, 'rejected', false)}
                      >
                        <XCircle aria-hidden="true" /> Descartar
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'feedback' && (
        <div className="admin-voting-stage">
          <form className="admin-voting-composer" onSubmit={promoteFeedbackGroup}>
            <header>
              <h3><MessageSquarePlus aria-hidden="true" /> Agrupar sugerencias de Ayuda y pasar a votación</h3>
              <p>
                Marca una o varias sugerencias duplicadas o relacionadas de Operaciones → Feedback para abrir una votación comunitaria.
              </p>
            </header>

            {data.feedback_suggestions.length === 0 ? (
              <div className="svk-chart-empty">No hay sugerencias recibidas desde Ayuda todavía.</div>
            ) : (
              <>
                <div className="admin-fb-checklist">
                  {data.feedback_suggestions.map((fb) => {
                    const checked = selectedFeedbackIds.includes(fb.id)
                    return (
                      <label className={`admin-fb-row${fb.linked_poll_id ? ' is-linked' : ''}`} key={fb.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={Boolean(fb.linked_poll_id)}
                          onChange={() =>
                            setSelectedFeedbackIds((prev) =>
                              checked ? prev.filter((id) => id !== fb.id) : [...prev, fb.id],
                            )
                          }
                        />
                        <div>
                          <p>{fb.message}</p>
                          <small>
                            #{fb.id} · {dateFormatter.format(new Date(fb.created_at))}
                            {fb.linked_poll_id ? ' · Ya vinculada a una votación' : ''}
                          </small>
                        </div>
                      </label>
                    )
                  })}
                </div>

                <div className="admin-voting-grid">
                  <label className="admin-voting-wide">
                    <span>Título de la votación agrupada</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={160}
                      placeholder="Ej. ¿Añadimos exportación de facturas en PDF?"
                      value={fbTitle}
                      onChange={(e) => setFbTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Formato</span>
                    <select value={fbPollType} onChange={(e) => setFbPollType(e.target.value as 'yes_no' | 'multi_choice')}>
                      <option value="yes_no">Sí / No</option>
                      <option value="multi_choice">Opción múltiple</option>
                    </select>
                  </label>
                  <label className="admin-voting-wide">
                    <span>Descripción para la comunidad</span>
                    <textarea
                      rows={2}
                      value={fbDescription}
                      onChange={(e) => setFbDescription(e.target.value)}
                      placeholder="Resumen de la petición recibida por varios usuarios…"
                    />
                  </label>
                </div>

                <div className="admin-voting-submit-row">
                  <button
                    type="submit"
                    className="button button-primary button-md"
                    disabled={selectedFeedbackIds.length === 0 || busyId === 'feedback-promote'}
                  >
                    Publicar votación ({selectedFeedbackIds.length} seleccionadas)
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </section>
  )
}
