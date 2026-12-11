import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Award,
  Crown,
  Gem,
  Handshake,
  Lightbulb,
  LoaderCircle,
  Lock,
  RefreshCw,
  Send,
  Vote,
} from 'lucide-react'
import { api } from '../lib/api'
import { AnimatedVoteBar, LockedFeaturePreview, ProgressionRail } from './StatsVisualKit'
import './CommunityVotingPanel.css'

export type PollOption = {
  id: string
  label: string
  description: string
  sort_order: number
  weighted_votes: number
  raw_votes: number
  share_percent: number
  is_user_choice: boolean
}

export type CommunityPoll = {
  id: string
  title: string
  description: string
  poll_type: 'multi_choice' | 'yes_no'
  status: 'draft' | 'open' | 'closed' | 'implemented'
  category_tag: string
  opens_at?: string | null
  closes_at?: string | null
  implemented_at?: string | null
  created_at?: string | null
  total_weighted_votes: number
  total_voters: number
  my_vote_option_id: string | null
  my_vote_weight: number | null
  options: PollOption[]
}

export type CommunityProposal = {
  id: string
  author_id: string
  author_name: string
  title: string
  description: string
  category_tag: string
  status: 'pending' | 'approved_for_voting' | 'rejected' | 'implemented'
  admin_note: string
  linked_poll_id: string | null
  created_at: string
  is_mine?: boolean
}

export type CommunityVotingBoard = {
  eligibility: {
    qualifying_review_count: number
    review_milestone: number
    can_vote: boolean
    vote_weight: number
    can_propose: boolean
    rank_label: string
    next_threshold: number | null
    remaining_reviews: number
    ladder: Array<{
      threshold: number
      rank: string
      benefit: string
      reached: boolean
    }>
  }
  polls: CommunityPoll[]
  proposals: CommunityProposal[]
}

let votingCache: { userId: string; expiresAt: number; promise: Promise<CommunityVotingBoard>; data?: CommunityVotingBoard } | undefined

export function prefetchCommunityVoting(userId: string) {
  if (votingCache?.userId === userId && votingCache.expiresAt > Date.now()) return votingCache.promise
  const promise = api<CommunityVotingBoard>('/api/v1/community/voting', { cache: 'no-store' })
    .then((data) => {
      if (votingCache?.promise === promise) votingCache.data = data
      return data
    })
    .catch((err) => {
      if (votingCache?.promise === promise) votingCache = undefined
      throw err
    })
  votingCache = { userId, expiresAt: Date.now() + 15_000, promise }
  return promise
}

export function clearCommunityVotingCache() {
  votingCache = undefined
}

const statusLabels: Record<CommunityPoll['status'], string> = {
  draft: 'Borrador',
  open: 'Abierta',
  closed: 'Cerrada',
  implemented: 'Implementada',
}

const proposalStatusLabels: Record<CommunityProposal['status'], string> = {
  pending: 'En revisión',
  approved_for_voting: 'En votación',
  rejected: 'No seleccionada',
  implemented: 'Implementada',
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

function formatWeight(weight: number) {
  return `×${Number.isInteger(weight) ? weight : weight.toFixed(1).replace('.', ',')}`
}

function applyOptimisticVote(
  poll: CommunityPoll,
  targetOptionId: string | null,
  voteWeight: number,
): CommunityPoll {
  const prevOptionId = poll.my_vote_option_id
  const prevWeight = poll.my_vote_weight ?? voteWeight
  const nextOptions = poll.options.map((opt) => {
    let weighted = opt.weighted_votes
    let raw = opt.raw_votes
    if (prevOptionId && opt.id === prevOptionId) {
      weighted = Math.max(0, Math.round((weighted - prevWeight) * 10) / 10)
      raw = Math.max(0, raw - 1)
    }
    if (targetOptionId && opt.id === targetOptionId) {
      weighted = Math.round((weighted + voteWeight) * 10) / 10
      raw += 1
    }
    return {
      ...opt,
      weighted_votes: weighted,
      raw_votes: raw,
      is_user_choice: opt.id === targetOptionId,
    }
  })
  const totalWeighted = Math.round(nextOptions.reduce((sum, o) => sum + o.weighted_votes, 0) * 10) / 10
  const totalVoters = Math.max(
    0,
    poll.total_voters - (prevOptionId ? 1 : 0) + (targetOptionId ? 1 : 0),
  )
  return {
    ...poll,
    my_vote_option_id: targetOptionId,
    my_vote_weight: targetOptionId ? voteWeight : null,
    total_weighted_votes: totalWeighted,
    total_voters: totalVoters,
    options: nextOptions.map((opt) => ({
      ...opt,
      share_percent: totalWeighted > 0 ? Math.round((opt.weighted_votes / totalWeighted) * 1000) / 10 : 0,
    })),
  }
}

export function CommunityVotingPanel({ userId }: { userId: string }) {
  const [board, setBoard] = useState<CommunityVotingBoard | null>(() =>
    votingCache?.userId === userId && votingCache.expiresAt > Date.now() ? votingCache.data ?? null : null,
  )
  const [error, setError] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [activeTab, setActiveTab] = useState<'polls' | 'proposals'>('polls')
  const [filter, setFilter] = useState<'all' | 'open' | 'implemented' | 'closed'>('all')
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null)
  const voteSeqRef = useRef<Record<string, number>>({})

  // Proposal form
  const [proposalTitle, setProposalTitle] = useState('')
  const [proposalCategory, setProposalCategory] = useState('Producto')
  const [proposalDescription, setProposalDescription] = useState('')
  const [proposalBusy, setProposalBusy] = useState(false)

  useEffect(() => {
    let active = true
    void prefetchCommunityVoting(userId)
      .then((res) => {
        if (!active) return
        setBoard(res)
        setError(false)
        setSelectedPollId((curr) => curr ?? res.polls[0]?.id ?? null)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => { active = false }
  }, [userId, refreshTick])

  const refresh = () => {
    clearCommunityVotingCache()
    setError(false)
    setRefreshTick((v) => v + 1)
  }

  const handleVote = async (pollId: string, optionId: string) => {
    if (!board) return
    const currentPoll = board.polls.find((p) => p.id === pollId)
    if (!currentPoll || !board.eligibility.can_vote || currentPoll.status !== 'open') return

    const isRemoving = currentPoll.my_vote_option_id === optionId
    const nextOptionId = isRemoving ? null : optionId
    const seq = (voteSeqRef.current[pollId] ?? 0) + 1
    voteSeqRef.current[pollId] = seq

    // Instant optimistic update with zero popup or button freeze
    const optimisticPoll = applyOptimisticVote(currentPoll, nextOptionId, board.eligibility.vote_weight)
    setBoard((prev) =>
      prev
        ? {
            ...prev,
            polls: prev.polls.map((p) => (p.id === pollId ? optimisticPoll : p)),
          }
        : prev,
    )
    clearCommunityVotingCache()

    try {
      const res = isRemoving
        ? await api<{ poll: CommunityPoll; eligibility: CommunityVotingBoard['eligibility'] }>(
            `/api/v1/community/polls/${pollId}/vote`,
            { method: 'DELETE' },
          )
        : await api<{ poll: CommunityPoll; eligibility: CommunityVotingBoard['eligibility'] }>(
            `/api/v1/community/polls/${pollId}/vote`,
            {
              method: 'POST',
              body: JSON.stringify({ option_id: optionId }),
            },
          )
      if (voteSeqRef.current[pollId] !== seq) return
      setBoard((prev) =>
        prev
          ? {
              ...prev,
              eligibility: res.eligibility,
              polls: prev.polls.map((p) => (p.id === pollId ? res.poll : p)),
            }
          : prev,
      )
      clearCommunityVotingCache()
    } catch (err) {
      if (voteSeqRef.current[pollId] !== seq) return
      setBoard((prev) =>
        prev
          ? {
              ...prev,
              polls: prev.polls.map((p) => (p.id === pollId ? currentPoll : p)),
            }
          : prev,
      )
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar tu voto')
    }
  }

  const handleSubmitProposal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!proposalTitle.trim() || proposalDescription.trim().length < 10) {
      toast.error('Indica un título y describe tu idea con al menos 10 caracteres.')
      return
    }
    setProposalBusy(true)
    try {
      const created = await api<CommunityProposal>('/api/v1/community/proposals', {
        method: 'POST',
        body: JSON.stringify({
          title: proposalTitle.trim(),
          description: proposalDescription.trim(),
          category_tag: proposalCategory,
        }),
      })
      setBoard((prev) => (prev ? { ...prev, proposals: [created, ...prev.proposals] } : prev))
      setProposalTitle('')
      setProposalDescription('')
      clearCommunityVotingCache()
      toast.success('Propuesta enviada para revisión de Administración')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo enviar la propuesta')
    } finally {
      setProposalBusy(false)
    }
  }

  if (!board && error) {
    return (
      <section className="voting-panel" aria-labelledby="voting-panel-title">
        <header className="stats-head">
          <h2 id="voting-panel-title" className="form-title">Votaciones de la comunidad</h2>
        </header>
        <div className="stats-state-box">
          <p role="alert">No se pudo cargar el tablero de votaciones.</p>
          <button type="button" className="login-button" onClick={refresh}>
            <RefreshCw aria-hidden="true" /> Reintentar
          </button>
        </div>
      </section>
    )
  }

  if (!board) {
    return (
      <section className="voting-panel" aria-labelledby="voting-panel-title">
        <header className="stats-head">
          <h2 id="voting-panel-title" className="form-title">Votaciones de la comunidad</h2>
        </header>
        <div className="stats-state-box" role="status">
          <LoaderCircle className="spin" aria-hidden="true" /> Cargando votaciones…
        </div>
      </section>
    )
  }

  const { eligibility, polls, proposals } = board
  const filteredPolls = polls.filter((poll) => filter === 'all' || poll.status === filter)
  const selectedPoll =
    filteredPolls.find((p) => p.id === selectedPollId) ??
    filteredPolls[0] ??
    null

  const ladderIcons = [Handshake, Award, Crown, Gem]
  const openPollsCount = polls.filter((p) => p.status === 'open').length

  return (
    <section className="voting-panel" aria-labelledby="voting-panel-title">
      <header className="stats-head">
        <h2 id="voting-panel-title" className="form-title">Votaciones de la comunidad</h2>
        <div className="stats-head-actions">
          <span className={`voting-power-pill${eligibility.can_vote ? ' is-active' : ''}`}>
            {eligibility.can_vote ? (
              <><Vote aria-hidden="true" /> {eligibility.rank_label} · Voto {formatWeight(eligibility.vote_weight)}</>
            ) : (
              <><Lock aria-hidden="true" /> Modo lectura · {eligibility.qualifying_review_count}/5 reseñas</>
            )}
          </span>
          <button type="button" className="rec-refresh-btn" aria-label="Actualizar votaciones" onClick={refresh}>
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>

      <ProgressionRail
        title="Tu peso en la comunidad"
        counterLabel={eligibility.can_vote ? `Peso ${formatWeight(eligibility.vote_weight)}` : `${eligibility.qualifying_review_count} reseñas`}
        currentValue={Math.max(eligibility.qualifying_review_count, eligibility.review_milestone)}
        unitSingular="reseña verificada"
        unitPlural="reseñas verificadas"
        stops={eligibility.ladder.map((step, idx) => ({
          key: step.threshold,
          threshold: step.threshold,
          shortLabel: `${step.threshold} reseñas`,
          title: step.rank,
          subtitle: step.benefit,
          reached: step.reached,
          icon: ladderIcons[idx] ?? Award,
          actionTo: !step.reached ? '/cuenta/recompensas' : undefined,
          actionLabel: !step.reached ? 'Ver mis recompensas' : undefined,
        }))}
      />

      {!eligibility.can_vote && (
        <aside className="voting-readonly-banner" role="note">
          <Lock aria-hidden="true" />
          <div>
            <strong>Modo lectura.</strong>{' '}
            <span>
              Te {eligibility.remaining_reviews === 1 ? 'falta 1 reseña verificada' : `faltan ${eligibility.remaining_reviews} reseñas verificadas`} para votar (×1).
            </span>
          </div>
          <Link to="/reservas">Ir a entrenamientos</Link>
        </aside>
      )}

      <nav className="rec-subtabs" role="tablist" aria-label="Secciones de votaciones">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'polls'}
          className={activeTab === 'polls' ? 'is-active' : ''}
          onClick={() => setActiveTab('polls')}
        >
          Votaciones <span className="rec-tab-count">{openPollsCount} activas</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'proposals'}
          className={activeTab === 'proposals' ? 'is-active' : ''}
          onClick={() => setActiveTab('proposals')}
        >
          Propuestas <span className="rec-tab-count">{proposals.length}</span>
        </button>
      </nav>

      {activeTab === 'polls' && (
        <div className="voting-stage" role="tabpanel" aria-label="Votaciones activas e historial">
          <div className="voting-filter-row" role="group" aria-label="Filtrar votaciones por estado">
            {(
              [
                ['all', 'Todas'],
                ['open', 'Abiertas'],
                ['implemented', 'Implementadas'],
                ['closed', 'Cerradas'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`voting-filter-chip${filter === key ? ' is-active' : ''}`}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredPolls.length === 0 ? (
            <div className="svk-chart-empty" role="status">
              No hay votaciones en esta categoría ahora mismo.
            </div>
          ) : (
            <div className="voting-master-detail">
              <div className="voting-menu-list" role="listbox" aria-label="Menú de votaciones">
                {filteredPolls.map((poll) => {
                  const isActive = selectedPoll?.id === poll.id
                  const leaderShare = poll.options.reduce((max, o) => Math.max(max, o.share_percent), 0)
                  return (
                    <button
                      key={poll.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      className={`voting-menu-card${isActive ? ' is-active' : ''}`}
                      onClick={() => setSelectedPollId(poll.id)}
                    >
                      <div className="voting-menu-top">
                        <span className={`voting-status-pill is-${poll.status}`}>{statusLabels[poll.status]}</span>
                        <span className="voting-type-tag">
                          {poll.poll_type === 'yes_no' ? 'Sí / No' : 'Elegir feature'}
                        </span>
                      </div>
                      <strong>{poll.title}</strong>
                      <div className="voting-menu-foot">
                        <span>{poll.category_tag}</span>
                        <span>
                          {poll.total_voters} {poll.total_voters === 1 ? 'participante' : 'participantes'}
                        </span>
                      </div>
                      {leaderShare > 0 && poll.total_weighted_votes > 0 && (
                        <div className="voting-menu-mini-bar" aria-hidden="true">
                          <span style={{ width: `${Math.min(100, leaderShare)}%` }} />
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>

              {selectedPoll && (
                <article className="voting-detail-card" key={selectedPoll.id} aria-live="polite">
                  <header className="voting-detail-head">
                    <div className="voting-detail-badges">
                      <span className={`voting-status-pill is-${selectedPoll.status}`}>
                        {statusLabels[selectedPoll.status]}
                      </span>
                      <span className="voting-type-tag">
                        {selectedPoll.poll_type === 'yes_no'
                          ? 'Decisión Sí / No'
                          : 'Elección entre funcionalidades'}
                      </span>
                      <span className="voting-cat-tag">{selectedPoll.category_tag}</span>
                    </div>
                    <h3>{selectedPoll.title}</h3>
                    {selectedPoll.description && <p>{selectedPoll.description}</p>}
                  </header>

                  <div className="voting-options-stack">
                    {(() => {
                      const maxWeighted = selectedPoll.options.reduce(
                        (max, o) => Math.max(max, o.weighted_votes),
                        0,
                      )
                      const canCast = eligibility.can_vote && selectedPoll.status === 'open'
                      return selectedPoll.options.map((opt) => {
                        const isLeading = maxWeighted > 0 && opt.weighted_votes === maxWeighted
                        return (
                          <AnimatedVoteBar
                            key={opt.id}
                            label={opt.label}
                            description={opt.description}
                            percent={opt.share_percent}
                            weightedVotes={opt.weighted_votes}
                            rawVotes={opt.raw_votes}
                            selected={opt.is_user_choice}
                            leading={isLeading}
                            interactive={canCast}
                            onClick={() => void handleVote(selectedPoll.id, opt.id)}
                          />
                        )
                      })
                    })()}
                  </div>

                  <footer className="voting-detail-foot">
                    <span>
                      <strong>
                        {Number.isInteger(selectedPoll.total_weighted_votes)
                          ? selectedPoll.total_weighted_votes
                          : selectedPoll.total_weighted_votes.toFixed(1).replace('.', ',')}
                      </strong>{' '}
                      puntos ponderados · {selectedPoll.total_voters}{' '}
                      {selectedPoll.total_voters === 1 ? 'voto' : 'votos'}
                    </span>
                    {selectedPoll.closes_at && (
                      <small>Cierre: {dateFormatter.format(new Date(selectedPoll.closes_at))}</small>
                    )}
                  </footer>
                </article>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'proposals' && (
        <div className="voting-stage" role="tabpanel" aria-label="Propuestas de funcionalidades">
          {eligibility.can_propose ? (
            <form className="voting-proposal-form" onSubmit={handleSubmitProposal}>
              <header>
                <span className="voting-elite-badge">
                  <Lightbulb aria-hidden="true" /> Embajador de élite · Envío directo
                </span>
                <h3>Propón una nueva funcionalidad</h3>
                <p>
                  El equipo de Administración revisará tu idea y, si se aprueba, la abrirá para que toda la comunidad pueda votarla.
                </p>
              </header>
              <div className="voting-proposal-fields">
                <label>
                  <span>Título de la funcionalidad</span>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={140}
                    placeholder="Ej. Planificador semanal de objetivos con mi entrenador"
                    value={proposalTitle}
                    onChange={(e) => setProposalTitle(e.target.value)}
                  />
                </label>
                <label>
                  <span>Área</span>
                  <select value={proposalCategory} onChange={(e) => setProposalCategory(e.target.value)}>
                    <option value="Producto">Producto</option>
                    <option value="Entrenamientos">Entrenamientos</option>
                    <option value="Estadísticas">Estadísticas</option>
                    <option value="Notificaciones">Notificaciones</option>
                    <option value="Comunidad">Comunidad</option>
                    <option value="Pagos">Pagos</option>
                  </select>
                </label>
                <label className="voting-field-full">
                  <span>¿Qué problema resuelve y cómo te gustaría que funcionase?</span>
                  <textarea
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={3}
                    placeholder="Cuéntanos el caso de uso concreto y por qué beneficiaría a otros clientes o entrenadores…"
                    value={proposalDescription}
                    onChange={(e) => setProposalDescription(e.target.value)}
                  />
                </label>
              </div>
              <div className="voting-proposal-actions">
                <button type="submit" className="button button-primary button-md" disabled={proposalBusy}>
                  {proposalBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                  Enviar propuesta para revisión
                </button>
              </div>
            </form>
          ) : (
            <LockedFeaturePreview
              title="Proponer funcionalidades"
              requirement="Embajador de élite · 75 reseñas verificadas"
              remainingLabel={`Te ${Math.max(1, 75 - Math.max(eligibility.qualifying_review_count, eligibility.review_milestone)) === 1 ? 'falta 1 reseña verificada' : `faltan ${Math.max(1, 75 - Math.max(eligibility.qualifying_review_count, eligibility.review_milestone))} reseñas verificadas`}.`}
              highlights={['Envío directo a Administración', 'Paso a votación', 'Voto ×2']}
              actionTo="/cuenta/recompensas"
              actionLabel="Ver recompensas"
            />
          )}

          <section className="svk-chart-card">
            <header className="svk-chart-head">
              <h3>Propuestas de la comunidad</h3>
            </header>
            {proposals.length === 0 ? (
              <div className="svk-chart-empty" role="status">
                Todavía no hay propuestas publicadas en este listado.
              </div>
            ) : (
              <div className="voting-proposals-list">
                {proposals.map((prop) => (
                  <article className="voting-proposal-card" key={prop.id}>
                    <header>
                      <div className="voting-detail-badges">
                        <span className={`voting-prop-pill is-${prop.status}`}>
                          {proposalStatusLabels[prop.status]}
                        </span>
                        <span className="voting-cat-tag">{prop.category_tag}</span>
                        {prop.is_mine && <span className="voting-mine-chip">Tuya</span>}
                      </div>
                      <time dateTime={prop.created_at}>{dateFormatter.format(new Date(prop.created_at))}</time>
                    </header>
                    <h4>{prop.title}</h4>
                    <p>{prop.description}</p>
                    {prop.admin_note && (
                      <p className="voting-admin-note">
                        <strong>Nota de Administración:</strong> {prop.admin_note}
                      </p>
                    )}
                    <footer>
                      <small>Propuesta por {prop.author_name}</small>
                      {prop.linked_poll_id && (
                        <button
                          type="button"
                          className="svk-inspector-link"
                          onClick={() => {
                            setActiveTab('polls')
                            setFilter('all')
                            setSelectedPollId(prop.linked_poll_id)
                          }}
                        >
                          Ver votación
                        </button>
                      )}
                    </footer>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
