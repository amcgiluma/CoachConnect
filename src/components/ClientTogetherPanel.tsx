import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  EyeOff,
  Flame,
  Link2,
  LoaderCircle,
  Lock,
  LogOut,
  Plus,
  SlidersHorizontal,
  Target,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import {
  archiveTogetherChallengeApi,
  buildFriendInviteUrl,
  createTogetherChallengeApi,
  createTogetherGroupApi,
  fetchSelfSocialPreview,
  fetchTogetherGroupDetail,
  generateGroupWrappedApi,
  getCachedSelfSocialPreview,
  getCachedTogetherGroupDetail,
  getCachedTogetherOverview,
  inviteTogetherGroupFriendsApi,
  leaveTogetherGroupApi,
  prefetchSelfSocialPreview,
  prefetchTogetherGroupDetail,
  prefetchTogetherOverview,
  projectSocialSelfPreview,
  respondFriendRequestApi,
  respondGroupInvitationApi,
  revokeFriendshipApi,
  saveTogetherPrivacy,
  sendFriendRequestApi,
  setCachedSelfSocialPreview,
  setCachedTogetherGroupDetail,
  setCachedTogetherOverview,
  type CollectiveWrappedEdition,
  type SocialProfileData,
  type TogetherComparison,
  type TogetherGroupDetail,
  type TogetherOverview,
  type TogetherPrivacySettings,
} from '../lib/together'
import {
  ClientAvatarBadge,
  FriendSocialProfileModal,
  PRIVACY_SWITCH_ITEMS,
  SocialProfileContent,
  TogetherPrivacyControls,
} from './ClientProfileViews'
import { DonutBreakdownCard, LockedFeaturePreview, MonthlyTrendChart } from './StatsVisualKit'
import './ClientTogetherPanel.css'

type MainTab = 'friends' | 'groups'
type GroupSubTab = 'comparison' | 'challenges' | 'wrapped'
type CompareMetric = 'sessions' | 'hours' | 'disciplines' | 'consistency'

const shortDateFormatter = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })

function formatShortDate(iso?: string | null): string {
  if (!iso) return ''
  const dt = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)
  return Number.isNaN(dt.getTime()) ? '' : shortDateFormatter.format(dt)
}

function formatNum(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

const METRIC_LABELS: Record<'sessions' | 'hours' | 'streak_weeks', { label: string; unit: string }> = {
  sessions: { label: 'Sesiones completadas', unit: 'sesiones' },
  hours: { label: 'Horas entrenadas', unit: 'h' },
  streak_weeks: { label: 'Semanas de constancia', unit: 'sem.' },
}

function ComparisonBoard({
  title,
  comparison,
  currentUserId,
  onSelectFriend,
}: {
  title: string
  comparison: TogetherComparison
  currentUserId: string
  onSelectFriend?: (userId: string) => void
}) {
  const [metric, setMetric] = useState<CompareMetric>('sessions')

  const metricTabs: Array<{ key: CompareMetric; label: string; icon: typeof Activity }> = [
    { key: 'sessions', label: 'Sesiones', icon: Activity },
    { key: 'hours', label: 'Horas', icon: Clock },
    { key: 'disciplines', label: 'Disciplinas', icon: BarChart3 },
    { key: 'consistency', label: 'Constancia', icon: Flame },
  ]

  const activeBlock =
    metric === 'sessions'
      ? comparison.sessions
      : metric === 'hours'
        ? comparison.hours
        : metric === 'consistency'
          ? comparison.consistency
          : null

  const maxValue = useMemo(() => {
    if (!activeBlock) return 1
    const vals = activeBlock.rows.map((r) => (r.shared && r.value != null ? r.value : 0))
    return Math.max(1, ...vals)
  }, [activeBlock])

  const sharingCount =
    metric === 'disciplines' ? comparison.disciplines.sharing_count : activeBlock?.sharing_count ?? 0

  return (
    <section className="tg-card" aria-label={title}>
      <header className="tg-card-head">
        <div>
          <h3>{title}</h3>
          <span className="tg-meta-inline">
            {sharingCount} de {comparison.total_members}{' '}
            {sharingCount === 1 ? 'comparte' : 'comparten'} esta métrica
          </span>
        </div>
        <div className="tg-pill-group" role="tablist" aria-label="Elegir métrica de comparativa">
          {metricTabs.map((tab) => {
            const Icon = tab.icon
            const active = metric === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={active ? 'is-active' : ''}
                onClick={() => setMetric(tab.key)}
              >
                <Icon size={14} aria-hidden="true" /> {tab.label}
              </button>
            )
          })}
        </div>
      </header>

      {metric === 'disciplines' ? (
        comparison.disciplines.sharing_count === 0 ? (
          <div className="tg-empty-inline" role="status">
            <EyeOff size={15} aria-hidden="true" />
            <span>Nadie comparte sus disciplinas en esta vista.</span>
          </div>
        ) : (
          <DonutBreakdownCard
            title="Disciplinas compartidas"
            slices={comparison.disciplines.items.map((item) => ({
              key: item.name,
              label: item.name,
              value: item.members_count,
              valueLabel: `${item.members_count} ${item.members_count === 1 ? 'persona' : 'personas'}`,
            }))}
            centerValue={String(comparison.disciplines.items.length)}
            centerLabel={comparison.disciplines.items.length === 1 ? 'disciplina' : 'disciplinas'}
            emptyCopy="Aún no hay disciplinas registradas entre quienes las comparten."
          />
        )
      ) : activeBlock ? (
        <>
          {activeBlock.sharing_count > 0 && (
            <div className="tg-compare-summary">
              {metric === 'sessions' && (
                <>
                  <span>
                    Total compartido: <strong>{comparison.sessions.total}</strong> sesiones
                  </span>
                  {comparison.sessions.average != null && (
                    <span>
                      Media: <strong>{formatNum(comparison.sessions.average)}</strong>
                    </span>
                  )}
                </>
              )}
              {metric === 'hours' && (
                <>
                  <span>
                    Total compartido: <strong>{formatNum(comparison.hours.total)} h</strong>
                  </span>
                  {comparison.hours.average != null && (
                    <span>
                      Media: <strong>{formatNum(comparison.hours.average)} h</strong>
                    </span>
                  )}
                </>
              )}
              {metric === 'consistency' && comparison.consistency.best_current_weeks != null && (
                <span>
                  Mejor racha actual:{' '}
                  <strong>
                    {comparison.consistency.best_current_weeks}{' '}
                    {comparison.consistency.best_current_weeks === 1 ? 'semana' : 'semanas'}
                  </strong>
                </span>
              )}
            </div>
          )}

          <ul className="tg-bar-list">
            {activeBlock.rows.map((row) => {
              const isMe = row.user_id === currentUserId
              const pct = row.shared && row.value != null ? Math.round((row.value / maxValue) * 100) : 0
              const formattedVal =
                !row.shared || row.value == null
                  ? 'Privado'
                  : metric === 'hours'
                    ? `${formatNum(row.value)} h`
                    : metric === 'consistency'
                      ? `${row.value} ${row.value === 1 ? 'semana' : 'semanas'}`
                      : `${row.value} ${row.value === 1 ? 'sesión' : 'sesiones'}`

              const nameNode =
                !isMe && onSelectFriend ? (
                  <button
                    type="button"
                    className="tg-row-person-btn"
                    onClick={() => onSelectFriend(row.user_id)}
                  >
                    <ClientAvatarBadge name={row.display_name} avatarUrl={row.avatar_url} size="sm" />
                    <span>{row.display_name}</span>
                  </button>
                ) : (
                  <span className="tg-row-person">
                    <ClientAvatarBadge name={row.display_name} avatarUrl={row.avatar_url} size="sm" />
                    <span>
                      {row.display_name}
                      {isMe ? ' (tú)' : ''}
                    </span>
                  </span>
                )

              return (
                <li key={row.user_id} className={`tg-bar-row${!row.shared ? ' is-private' : ''}`}>
                  <div className="tg-bar-row-top">
                    {nameNode}
                    <strong className="tg-bar-value">
                      {!row.shared && <EyeOff size={13} aria-hidden="true" />}
                      {formattedVal}
                    </strong>
                  </div>
                  <div className="tg-progress-track" aria-hidden="true">
                    {row.shared && (
                      <span
                        className={`tg-progress-fill${isMe ? ' is-self' : ''}`}
                        style={{ width: `${row.value ? Math.max(4, pct) : 0}%` }}
                      />
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function CollectiveWrappedView({ edition }: { edition: CollectiveWrappedEdition }) {
  const hasSessions = edition.sessions_block.sharing_count > 0
  const hasHours = edition.hours_block.sharing_count > 0
  const hasDisciplines = edition.disciplines_block.sharing_count > 0
  const hasConsistency = edition.consistency_block.sharing_count > 0

  return (
    <div className="tg-wrapped-stage">
      <header className="tg-wrapped-hero">
        <div className="tg-wrapped-hero-copy">
          <span className="tg-wrapped-period">
            <Calendar size={14} aria-hidden="true" />
            {edition.period_label} ({formatShortDate(edition.period_start)} – {formatShortDate(edition.period_end)})
          </span>
          <h4>{edition.archetype}</h4>
          <p>{edition.headline}</p>
        </div>
        <span className="tg-meta-inline">Generado por {edition.generated_by_name}</span>
      </header>

      <dl className="tg-wrapped-kpis" aria-label="Resumen colectivo del periodo">
        {hasSessions && (
          <div className="tg-wrapped-kpi is-featured">
            <dt>
              <Activity size={14} aria-hidden="true" /> Sesiones del grupo
            </dt>
            <dd>{edition.sessions_block.total ?? 0}</dd>
            <small>
              {edition.sessions_block.sharing_count} de {edition.total_members} miembros
            </small>
          </div>
        )}
        {hasHours && (
          <div className="tg-wrapped-kpi">
            <dt>
              <Clock size={14} aria-hidden="true" /> Horas compartidas
            </dt>
            <dd>{formatNum(edition.hours_block.total ?? 0)} h</dd>
            <small>
              {edition.hours_block.sharing_count} de {edition.total_members} miembros
            </small>
          </div>
        )}
        {hasConsistency && (
          <div className="tg-wrapped-kpi">
            <dt>
              <Flame size={14} aria-hidden="true" /> Mejor racha
            </dt>
            <dd>{edition.consistency_block.best_streak_weeks ?? 0} sem.</dd>
            <small>
              {edition.consistency_block.sharing_count} de {edition.total_members} miembros
            </small>
          </div>
        )}
        {hasDisciplines && edition.disciplines_block.top_discipline && (
          <div className="tg-wrapped-kpi">
            <dt>
              <Award size={14} aria-hidden="true" /> Disciplina destacada
            </dt>
            <dd className="is-text">{edition.disciplines_block.top_discipline}</dd>
            <small>
              {edition.disciplines_block.sharing_count} de {edition.total_members} miembros
            </small>
          </div>
        )}
      </dl>

      <div className="tg-wrapped-charts">
        {hasSessions && edition.sessions_block.monthly_series.length > 0 && (
          <MonthlyTrendChart
            title="Sesiones por mes"
            data={edition.sessions_block.monthly_series}
            seriesKey="sessions"
            seriesLabel="Sesiones"
            variant="bar"
            emptyCopy="Sin sesiones compartidas en este periodo."
          />
        )}
        {hasDisciplines && (
          <DonutBreakdownCard
            title="Disciplinas del grupo"
            slices={edition.disciplines_block.items.map((item) => ({
              key: item.name,
              label: item.name,
              value: item.members_count,
              valueLabel: `${item.members_count} ${item.members_count === 1 ? 'persona' : 'personas'}`,
            }))}
            centerValue={String(edition.disciplines_block.items.length)}
            centerLabel={edition.disciplines_block.items.length === 1 ? 'disciplina' : 'disciplinas'}
            emptyCopy="Sin disciplinas registradas en este periodo."
          />
        )}
      </div>

      <section className="tg-wrapped-members" aria-label="Participación en el Wrapped colectivo">
        <h5>Participantes</h5>
        <div className="tg-table-scroll">
          <table className="tg-wrapped-table">
            <thead>
              <tr>
                <th scope="col">Miembro</th>
                <th scope="col">Sesiones</th>
                <th scope="col">Horas</th>
                <th scope="col">Racha</th>
              </tr>
            </thead>
            <tbody>
              {edition.members.map((m) => (
                <tr key={m.user_id}>
                  <td>
                    <span className="tg-row-person">
                      <ClientAvatarBadge name={m.display_name} avatarUrl={m.avatar_url} size="sm" />
                      <span>{m.display_name}</span>
                    </span>
                  </td>
                  <td>{m.sessions != null ? m.sessions : <span className="tg-private-cell">Privado</span>}</td>
                  <td>
                    {m.hours != null ? `${formatNum(m.hours)} h` : <span className="tg-private-cell">Privado</span>}
                  </td>
                  <td>
                    {m.best_streak_weeks != null ? (
                      `${m.best_streak_weeks} sem.`
                    ) : (
                      <span className="tg-private-cell">Privado</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

export function ClientTogetherPanel({ userId }: { userId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const addInputId = useId()
  const [overview, setOverview] = useState<TogetherOverview | null>(() => getCachedTogetherOverview(userId))
  const [loading, setLoading] = useState(!overview)
  const [error, setError] = useState('')
  const [mainTab, setMainTab] = useState<MainTab>('friends')

  // Inline privacy & self-preview drawer right inside Together
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [selfPreview, setSelfPreview] = useState<SocialProfileData | null>(() => getCachedSelfSocialPreview(userId))
  const [selfPreviewLoading, setSelfPreviewLoading] = useState(false)
  const privacySaveSeqRef = useRef(0)
  const groupLoadSeqRef = useRef(0)

  // Add friend form
  const [codeInput, setCodeInput] = useState('')
  const [sendingRequest, setSendingRequest] = useState(false)
  const [busyActionId, setBusyActionId] = useState<string | null>(null)

  // Friend social modal
  const [selectedFriend, setSelectedFriend] = useState<{
    userId: string
    friendshipId?: string
    displayName?: string
  } | null>(null)

  // Groups state
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null)
  const [groupDetail, setGroupDetail] = useState<TogetherGroupDetail | null>(null)
  const [groupLoading, setGroupLoading] = useState(false)
  const [groupSubTab, setGroupSubTab] = useState<GroupSubTab>('comparison')

  // Create group form
  const [showCreateGroup, setShowCreateGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupDesc, setGroupDesc] = useState('')
  const [groupSelectedFriends, setGroupSelectedFriends] = useState<string[]>([])
  const [creatingGroup, setCreatingGroup] = useState(false)

  // Invite friends into existing group
  const [showInviteForm, setShowInviteForm] = useState(false)
  const [inviteSelection, setInviteSelection] = useState<string[]>([])
  const [invitingFriends, setInvitingFriends] = useState(false)
  const [confirmLeaveGroup, setConfirmLeaveGroup] = useState(false)

  // Create challenge form
  const [showCreateChallenge, setShowCreateChallenge] = useState(false)
  const [chTitle, setChTitle] = useState('')
  const [chMode, setChMode] = useState<'team' | 'individual'>('team')
  const [chMetric, setChMetric] = useState<'sessions' | 'hours' | 'streak_weeks'>('sessions')
  const [chTarget, setChTarget] = useState('12')
  const [chStart, setChStart] = useState(() => todayIso())
  const [chEnd, setChEnd] = useState(() => addDaysIso(todayIso(), 30))
  const [creatingChallenge, setCreatingChallenge] = useState(false)

  // Generate Collective Wrapped form
  const [showWrappedForm, setShowWrappedForm] = useState(false)
  const [wrappedPreset, setWrappedPreset] = useState<'year' | '90d' | 'custom'>('year')
  const [wrappedLabel, setWrappedLabel] = useState(() => `Año ${new Date().getFullYear()}`)
  const [wrappedStart, setWrappedStart] = useState(() => `${new Date().getFullYear()}-01-01`)
  const [wrappedEnd, setWrappedEnd] = useState(() => todayIso())
  const [generatingWrapped, setGeneratingWrapped] = useState(false)
  const [activeWrappedId, setActiveWrappedId] = useState<string | null>(null)

  const loadOverview = useCallback(async (options?: { force?: boolean }) => {
    try {
      const data = await prefetchTogetherOverview(userId, options)
      setOverview(data)
      setError('')
      setSelectedGroupId((current) => {
        if (current && data.groups.some((g) => g.id === current)) return current
        return data.groups[0]?.id ?? null
      })
      // Warm up self-preview and up to 4 groups quietly so opening Privacy or switching groups feels instant
      void prefetchSelfSocialPreview(userId)
        .then((preview) => setSelfPreview(preview))
        .catch(() => undefined)
      data.groups.slice(0, 4).forEach((grp) => {
        void prefetchTogetherGroupDetail(grp.id).catch(() => undefined)
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Together.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview])

  // Prefill ?add=AMIGO-XXXX from deep link
  useEffect(() => {
    const code = searchParams.get('add')
    if (code) {
      setCodeInput(code.trim().toUpperCase())
      setMainTab('friends')
      const next = new URLSearchParams(searchParams)
      next.delete('add')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const loadGroupDetail = useCallback(async (groupId: string, options?: { force?: boolean }) => {
    const seq = ++groupLoadSeqRef.current
    const cached = options?.force ? null : getCachedTogetherGroupDetail(groupId)
    setConfirmLeaveGroup(false)
    setShowInviteForm(false)

    if (cached) {
      setGroupDetail(cached)
      setGroupLoading(false)
      setActiveWrappedId((prev) =>
        prev && cached.wrapped_editions.some((w) => w.id === prev)
          ? prev
          : cached.wrapped_editions[0]?.id ?? null,
      )
      return
    }

    setGroupLoading(true)
    try {
      const detail = await prefetchTogetherGroupDetail(groupId, options)
      if (seq !== groupLoadSeqRef.current) return
      setGroupDetail(detail)
      setActiveWrappedId((prev) =>
        prev && detail.wrapped_editions.some((w) => w.id === prev)
          ? prev
          : detail.wrapped_editions[0]?.id ?? null,
      )
    } catch (err) {
      if (seq !== groupLoadSeqRef.current) return
      toast.error(err instanceof Error ? err.message : 'No se pudo abrir el grupo.')
    } finally {
      if (seq === groupLoadSeqRef.current) setGroupLoading(false)
    }
  }, [])

  useEffect(() => {
    if (mainTab === 'groups' && selectedGroupId) {
      void loadGroupDetail(selectedGroupId)
    } else if (!selectedGroupId) {
      setGroupDetail(null)
    }
  }, [mainTab, selectedGroupId, loadGroupDetail])

  // Load self social preview when user opens the inline "Qué compartes" panel
  useEffect(() => {
    if (!privacyOpen) return
    const cached = getCachedSelfSocialPreview(userId)
    if (cached) {
      setSelfPreview(cached)
      setSelfPreviewLoading(false)
      return
    }
    let active = true
    setSelfPreviewLoading(true)
    void prefetchSelfSocialPreview(userId)
      .then((res) => {
        if (active) setSelfPreview(res)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setSelfPreviewLoading(false)
      })
    return () => {
      active = false
    }
  }, [privacyOpen, userId])

  const handleTogglePrivacy = (key: keyof TogetherPrivacySettings) => {
    if (!overview) return
    const prevPrivacy = overview.privacy
    const prevSelfPreview = selfPreview
    const nextPrivacy: TogetherPrivacySettings = {
      ...overview.privacy,
      [key]: !overview.privacy[key],
    }

    setOverview((prev) => (prev ? { ...prev, privacy: nextPrivacy } : prev))
    let needsPreviewRefresh = false
    if (selfPreview) {
      const { projected, needsServerRefresh } = projectSocialSelfPreview(selfPreview, nextPrivacy)
      needsPreviewRefresh = needsServerRefresh
      setSelfPreview(projected)
      setCachedSelfSocialPreview(userId, projected)
    }

    const seq = ++privacySaveSeqRef.current
    void saveTogetherPrivacy(nextPrivacy)
      .then(async (saved) => {
        if (seq !== privacySaveSeqRef.current) return
        setOverview((prev) => (prev ? { ...prev, privacy: saved } : prev))
        if (privacyOpen && needsPreviewRefresh) {
          const refreshed = await fetchSelfSocialPreview()
          if (seq === privacySaveSeqRef.current) {
            setSelfPreview(refreshed)
            setCachedSelfSocialPreview(userId, refreshed)
          }
        }
        // Silently refresh comparison/group aggregates in background without blocking toggles
        void prefetchTogetherOverview(userId, { force: true })
          .then((freshOverview) => {
            if (seq === privacySaveSeqRef.current) {
              setOverview((prev) => (prev ? { ...freshOverview, privacy: prev.privacy } : freshOverview))
            }
          })
          .catch(() => undefined)
        if (selectedGroupId && mainTab === 'groups') {
          void fetchTogetherGroupDetail(selectedGroupId)
            .then((detail) => {
              if (seq === privacySaveSeqRef.current) setGroupDetail(detail)
            })
            .catch(() => undefined)
        }
      })
      .catch((err) => {
        if (seq !== privacySaveSeqRef.current) return
        setOverview((prev) => (prev ? { ...prev, privacy: prevPrivacy } : prev))
        if (prevSelfPreview) {
          setSelfPreview(prevSelfPreview)
          setCachedSelfSocialPreview(userId, prevSelfPreview)
        }
        toast.error(err instanceof Error ? err.message : 'No se pudo guardar el cambio.')
      })
  }

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(message)
    } catch {
      toast.error('No se pudo copiar al portapapeles.')
    }
  }

  const handleSendFriendRequest = async (event: FormEvent) => {
    event.preventDefault()
    if (!codeInput.trim()) return
    setSendingRequest(true)
    try {
      await sendFriendRequestApi({ code_or_link: codeInput.trim() })
      setCodeInput('')
      await loadOverview({ force: true })
      toast.success('Solicitud de amistad enviada')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.')
    } finally {
      setSendingRequest(false)
    }
  }

  const handleConnectInvited = async (targetUserId: string) => {
    if (!overview) return
    const person = overview.invited_suggestions.find((p) => p.user_id === targetUserId)
    const previous = overview
    if (person) {
      const optimistic: TogetherOverview = {
        ...overview,
        invited_suggestions: overview.invited_suggestions.filter((p) => p.user_id !== targetUserId),
        outgoing_requests: [
          ...overview.outgoing_requests,
          {
            friendship_id: `pending-${targetUserId}`,
            user_id: person.user_id,
            display_name: person.display_name,
            avatar_url: person.avatar_url,
            created_at: new Date().toISOString(),
          },
        ],
      }
      setOverview(optimistic)
      setCachedTogetherOverview(userId, optimistic)
    }
    setBusyActionId(targetUserId)
    try {
      await sendFriendRequestApi({ target_user_id: targetUserId })
      void loadOverview({ force: true })
    } catch (err) {
      setOverview(previous)
      setCachedTogetherOverview(userId, previous)
      toast.error(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.')
    } finally {
      setBusyActionId(null)
    }
  }

  const handleRespondRequest = async (friendshipId: string, action: 'accept' | 'reject' | 'cancel') => {
    if (!overview) return
    const previous = overview
    const incoming = overview.incoming_requests.find((r) => r.friendship_id === friendshipId)
    const nextFriends =
      action === 'accept' && incoming
        ? [
            ...overview.friends,
            {
              friendship_id: incoming.friendship_id,
              user_id: incoming.user_id,
              display_name: incoming.display_name,
              avatar_url: incoming.avatar_url,
              connected_at: new Date().toISOString(),
              preview: {
                locked: !overview.unlocks.can_compare_friends,
                sessions: null,
                hours: null,
                current_streak_weeks: null,
                top_discipline: null,
                shared_count: 5,
              },
            },
          ].sort((a, b) => a.display_name.localeCompare(b.display_name, 'es'))
        : overview.friends

    const optimistic: TogetherOverview = {
      ...overview,
      incoming_requests: overview.incoming_requests.filter((r) => r.friendship_id !== friendshipId),
      outgoing_requests: overview.outgoing_requests.filter((r) => r.friendship_id !== friendshipId),
      friends: nextFriends,
    }
    setOverview(optimistic)
    setCachedTogetherOverview(userId, optimistic)

    try {
      await respondFriendRequestApi(friendshipId, action)
      void loadOverview({ force: true })
    } catch (err) {
      setOverview(previous)
      setCachedTogetherOverview(userId, previous)
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar la solicitud.')
    }
  }

  const handleRemoveFriend = async (friendshipId: string) => {
    const previous = overview
    if (overview) {
      const optimistic: TogetherOverview = {
        ...overview,
        friends: overview.friends.filter((f) => f.friendship_id !== friendshipId),
      }
      setOverview(optimistic)
      setCachedTogetherOverview(userId, optimistic)
    }
    try {
      await revokeFriendshipApi(friendshipId)
      void loadOverview({ force: true })
      if (selectedGroupId && mainTab === 'groups') {
        void loadGroupDetail(selectedGroupId, { force: true })
      }
    } catch (err) {
      if (previous) {
        setOverview(previous)
        setCachedTogetherOverview(userId, previous)
      }
      toast.error(err instanceof Error ? err.message : 'No se pudo eliminar la conexión.')
      throw err
    }
  }

  const handleCreateGroup = async (event: FormEvent) => {
    event.preventDefault()
    if (!groupName.trim()) return
    const trimmedName = groupName.trim()
    const trimmedDesc = groupDesc.trim()
    const invitedIds = [...groupSelectedFriends]
    setCreatingGroup(true)
    try {
      const created = await createTogetherGroupApi({
        name: trimmedName,
        description: trimmedDesc,
        friend_ids: invitedIds,
      })
      const newSummary = {
        id: created.id,
        name: created.name || trimmedName,
        description: created.description ?? trimmedDesc,
        role: 'owner' as const,
        member_count: 1,
        active_challenges_count: 0,
        wrapped_count: 0,
        created_at: created.created_at ?? new Date().toISOString(),
      }
      if (overview) {
        const nextOverview: TogetherOverview = {
          ...overview,
          groups: [...overview.groups.filter((g) => g.id !== created.id), newSummary].sort((a, b) =>
            a.name.localeCompare(b.name, 'es'),
          ),
        }
        setOverview(nextOverview)
        setCachedTogetherOverview(userId, nextOverview)
      }
      if (created.detail) {
        setGroupDetail(created.detail)
        setCachedTogetherGroupDetail(created.id, created.detail)
        setActiveWrappedId(created.detail.wrapped_editions[0]?.id ?? null)
      }
      setSelectedGroupId(created.id)
      setMainTab('groups')
      setGroupSubTab('comparison')
      setGroupName('')
      setGroupDesc('')
      setGroupSelectedFriends([])
      setShowCreateGroup(false)
      void loadOverview({ force: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear el grupo.')
    } finally {
      setCreatingGroup(false)
    }
  }

  const handleRespondGroupInvite = async (groupId: string, action: 'accept' | 'decline') => {
    if (!overview) return
    const previous = overview
    const inv = overview.group_invitations.find((g) => g.group_id === groupId)
    const nextGroups =
      action === 'accept' && inv
        ? [
            ...overview.groups.filter((g) => g.id !== groupId),
            {
              id: inv.group_id,
              name: inv.group_name,
              description: inv.description,
              role: 'member' as const,
              member_count: 2,
              active_challenges_count: 0,
              wrapped_count: 0,
              created_at: inv.created_at,
            },
          ].sort((a, b) => a.name.localeCompare(b.name, 'es'))
        : overview.groups

    const optimistic: TogetherOverview = {
      ...overview,
      group_invitations: overview.group_invitations.filter((g) => g.group_id !== groupId),
      groups: nextGroups,
    }
    setOverview(optimistic)
    setCachedTogetherOverview(userId, optimistic)
    if (action === 'accept') {
      setSelectedGroupId(groupId)
      setMainTab('groups')
    }

    try {
      await respondGroupInvitationApi(groupId, action)
      if (action === 'accept') {
        void loadGroupDetail(groupId, { force: true })
      }
      void loadOverview({ force: true })
    } catch (err) {
      setOverview(previous)
      setCachedTogetherOverview(userId, previous)
      toast.error(err instanceof Error ? err.message : 'No se pudo responder a la invitación.')
    }
  }

  const handleInviteToGroup = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedGroupId || inviteSelection.length === 0) return
    const previousDetail = groupDetail
    const selectedIds = [...inviteSelection]

    if (groupDetail && groupDetail.group.id === selectedGroupId) {
      const invitedNow = groupDetail.invitable_friends
        .filter((f) => selectedIds.includes(f.user_id))
        .map((f) => ({
          user_id: f.user_id,
          display_name: f.display_name,
          avatar_url: f.avatar_url,
          status: 'invited',
        }))
      const optimisticDetail: TogetherGroupDetail = {
        ...groupDetail,
        invited_members: [...groupDetail.invited_members, ...invitedNow],
        invitable_friends: groupDetail.invitable_friends.filter((f) => !selectedIds.includes(f.user_id)),
      }
      setGroupDetail(optimisticDetail)
      setCachedTogetherGroupDetail(selectedGroupId, optimisticDetail)
    }

    setInviteSelection([])
    setShowInviteForm(false)
    setInvitingFriends(true)
    try {
      await inviteTogetherGroupFriendsApi(selectedGroupId, selectedIds)
      void loadGroupDetail(selectedGroupId, { force: true })
    } catch (err) {
      if (previousDetail) {
        setGroupDetail(previousDetail)
        setCachedTogetherGroupDetail(selectedGroupId, previousDetail)
      }
      toast.error(err instanceof Error ? err.message : 'No se pudo invitar a tus amigos.')
    } finally {
      setInvitingFriends(false)
    }
  }

  const handleLeaveGroup = async () => {
    if (!selectedGroupId) return
    const leavingId = selectedGroupId
    const previousOverview = overview
    const previousDetail = groupDetail
    setConfirmLeaveGroup(false)
    if (overview) {
      const remaining = overview.groups.filter((g) => g.id !== leavingId)
      const optimistic: TogetherOverview = { ...overview, groups: remaining }
      setOverview(optimistic)
      setCachedTogetherOverview(userId, optimistic)
      setSelectedGroupId(remaining[0]?.id ?? null)
      if (!remaining[0]) setGroupDetail(null)
    }
    setBusyActionId(leavingId)
    try {
      await leaveTogetherGroupApi(leavingId)
      void loadOverview({ force: true })
    } catch (err) {
      if (previousOverview) {
        setOverview(previousOverview)
        setCachedTogetherOverview(userId, previousOverview)
      }
      setSelectedGroupId(leavingId)
      setGroupDetail(previousDetail)
      toast.error(err instanceof Error ? err.message : 'No se pudo salir del grupo.')
    } finally {
      setBusyActionId(null)
    }
  }

  const handleCreateChallenge = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedGroupId || !chTitle.trim()) return
    setCreatingChallenge(true)
    try {
      await createTogetherChallengeApi(selectedGroupId, {
        title: chTitle.trim(),
        mode: chMode,
        metric: chMetric,
        target_value: Number(chTarget),
        start_date: chStart,
        end_date: chEnd,
      })
      setChTitle('')
      setShowCreateChallenge(false)
      await loadGroupDetail(selectedGroupId, { force: true })
      void loadOverview({ force: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear el reto.')
    } finally {
      setCreatingChallenge(false)
    }
  }

  const handleArchiveChallenge = async (challengeId: string) => {
    if (!selectedGroupId) return
    const previousDetail = groupDetail
    if (groupDetail && groupDetail.group.id === selectedGroupId) {
      const optimistic: TogetherGroupDetail = {
        ...groupDetail,
        challenges: groupDetail.challenges.filter((c) => c.id !== challengeId),
      }
      setGroupDetail(optimistic)
      setCachedTogetherGroupDetail(selectedGroupId, optimistic)
    }
    setBusyActionId(challengeId)
    try {
      await archiveTogetherChallengeApi(selectedGroupId, challengeId)
      void loadGroupDetail(selectedGroupId, { force: true })
      void loadOverview({ force: true })
    } catch (err) {
      if (previousDetail) {
        setGroupDetail(previousDetail)
        setCachedTogetherGroupDetail(selectedGroupId, previousDetail)
      }
      toast.error(err instanceof Error ? err.message : 'No se pudo archivar el reto.')
    } finally {
      setBusyActionId(null)
    }
  }

  const applyWrappedPreset = (preset: 'year' | '90d' | 'custom') => {
    setWrappedPreset(preset)
    const today = todayIso()
    if (preset === 'year') {
      const yr = new Date().getFullYear()
      setWrappedLabel(`Año ${yr}`)
      setWrappedStart(`${yr}-01-01`)
      setWrappedEnd(today)
    } else if (preset === '90d') {
      setWrappedLabel('Últimos 90 días')
      setWrappedStart(addDaysIso(today, -90))
      setWrappedEnd(today)
    }
  }

  const handleGenerateWrapped = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedGroupId || !wrappedLabel.trim()) return
    setGeneratingWrapped(true)
    try {
      const created = await generateGroupWrappedApi(selectedGroupId, {
        period_label: wrappedLabel.trim(),
        period_start: wrappedStart,
        period_end: wrappedEnd,
      })
      setShowWrappedForm(false)
      setActiveWrappedId(created.id)
      await loadGroupDetail(selectedGroupId, { force: true })
      void loadOverview({ force: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo generar el Wrapped colectivo.')
    } finally {
      setGeneratingWrapped(false)
    }
  }

  if (loading) {
    return (
      <div className="tg-loading" role="status">
        <LoaderCircle size={18} className="spin" aria-hidden="true" />
        <span>Cargando Together…</span>
      </div>
    )
  }

  if (error || !overview) {
    return (
      <div className="tg-error" role="alert">
        <span>{error || 'No se pudo cargar Together.'}</span>
        <button type="button" className="tg-btn-secondary" onClick={() => void loadOverview()}>
          Reintentar
        </button>
      </div>
    )
  }

  const enabledMetricsCount = PRIVACY_SWITCH_ITEMS.filter((item) => overview.privacy[item.key]).length
  const activeMetricNames = PRIVACY_SWITCH_ITEMS.filter((item) => overview.privacy[item.key]).map(
    (item) => item.shortLabel,
  )
  const pendingFriendsCount = overview.incoming_requests.length
  const pendingGroupsCount = overview.group_invitations.length
  const friendByUserId = new Map(overview.friends.map((f) => [f.user_id, f]))
  const currentWrapped =
    groupDetail?.wrapped_editions.find((w) => w.id === activeWrappedId) ??
    groupDetail?.wrapped_editions[0] ??
    null

  return (
    <div className="tg-page">
      <header className="tg-header">
        <div className="tg-header-copy">
          <h2>Together</h2>
        </div>

        <div className="tg-header-sharing">
          {!privacyOpen && activeMetricNames.length > 0 && (
            <ul className="tg-sharing-pills" aria-label="Métricas que compartes">
              {activeMetricNames.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          )}
          {!privacyOpen && activeMetricNames.length === 0 && (
            <span className="tg-meta-inline">Todo en privado</span>
          )}
          <button
            type="button"
            className={`tg-privacy-trigger${privacyOpen ? ' is-open' : ''}`}
            aria-expanded={privacyOpen}
            onClick={() => setPrivacyOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>
              {privacyOpen
                ? 'Ocultar privacidad'
                : `Privacidad (${enabledMetricsCount}/${PRIVACY_SWITCH_ITEMS.length})`}
            </span>
          </button>
        </div>
      </header>

      {privacyOpen && (
        <section className="tg-privacy-drawer" aria-label="Qué compartes en Together">
          <div className="tg-privacy-drawer-grid">
            <div className="tg-privacy-drawer-controls">
              <div className="tg-card-head">
                <h3>Qué compartes</h3>
                <button
                  type="button"
                  className="tg-icon-btn"
                  aria-label="Cerrar ajustes de privacidad"
                  onClick={() => setPrivacyOpen(false)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <TogetherPrivacyControls
                privacy={overview.privacy}
                busyKey={null}
                onToggle={handleTogglePrivacy}
              />
              <p className="tg-hint">
                Se aplica en tu perfil social, comparativas, retos y Wrapped colectivo.
              </p>
            </div>
            <div className="tg-privacy-drawer-preview">
              {selfPreviewLoading && !selfPreview ? (
                <div className="tg-loading" role="status">
                  <LoaderCircle size={16} className="spin" aria-hidden="true" />
                  <span>Actualizando vista previa…</span>
                </div>
              ) : selfPreview ? (
                <SocialProfileContent data={selfPreview} />
              ) : null}
            </div>
          </div>
        </section>
      )}

      <div className="tg-main-tabs" role="tablist" aria-label="Secciones de Together">
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === 'friends'}
          className={mainTab === 'friends' ? 'is-active' : ''}
          onClick={() => setMainTab('friends')}
        >
          <Users size={15} aria-hidden="true" />
          Amigos
          {overview.friends.length > 0 && <span className="tg-tab-count">{overview.friends.length}</span>}
          {pendingFriendsCount > 0 && (
            <span className="tg-tab-alert" aria-label={`${pendingFriendsCount} solicitudes pendientes`}>
              {pendingFriendsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === 'groups'}
          className={mainTab === 'groups' ? 'is-active' : ''}
          onClick={() => setMainTab('groups')}
        >
          <Target size={15} aria-hidden="true" />
          Grupos y retos
          {overview.groups.length > 0 && <span className="tg-tab-count">{overview.groups.length}</span>}
          {pendingGroupsCount > 0 && (
            <span className="tg-tab-alert" aria-label={`${pendingGroupsCount} invitaciones a grupos`}>
              {pendingGroupsCount}
            </span>
          )}
        </button>
      </div>

      {mainTab === 'friends' && (
        <div className="tg-stack">
          <section className="tg-connect-card" aria-label="Conectar con amigos">
            <form className="tg-add-form" onSubmit={handleSendFriendRequest}>
              <label htmlFor={addInputId}>Añadir amigo por código o enlace</label>
              <div className="tg-add-row">
                <input
                  id={addInputId}
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="AMIGO-XXXXXX o enlace de amistad"
                  autoComplete="off"
                />
                <button type="submit" className="tg-btn-primary" disabled={sendingRequest || !codeInput.trim()}>
                  <UserPlus size={15} aria-hidden="true" />
                  {sendingRequest ? 'Enviando…' : 'Enviar solicitud'}
                </button>
              </div>
            </form>

            <div className="tg-own-code">
              <span className="tg-own-code-label">Tu código de amistad</span>
              <div className="tg-own-code-row">
                <code className="tg-code-pill">{overview.friend_code}</code>
                <button
                  type="button"
                  className="tg-icon-btn"
                  aria-label="Copiar código de amistad"
                  onClick={() => void copyText(overview.friend_code, 'Código de amistad copiado')}
                >
                  <Copy size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="tg-btn-secondary tg-btn-compact"
                  onClick={() =>
                    void copyText(buildFriendInviteUrl(overview.friend_code), 'Enlace de amistad copiado')
                  }
                >
                  <Link2 size={14} aria-hidden="true" /> Copiar enlace
                </button>
              </div>
            </div>
          </section>

          {(overview.incoming_requests.length > 0 || overview.outgoing_requests.length > 0) && (
            <section className="tg-card" aria-label="Solicitudes de amistad pendientes">
              <header className="tg-card-head">
                <h3>Solicitudes pendientes</h3>
              </header>
              <ul className="tg-request-list">
                {overview.incoming_requests.map((req) => (
                  <li key={req.friendship_id} className="tg-request-row">
                    <span className="tg-row-person">
                      <ClientAvatarBadge name={req.display_name} avatarUrl={req.avatar_url} size="sm" />
                      <span>
                        <strong>{req.display_name}</strong>
                        <small>Quiere conectar contigo</small>
                      </span>
                    </span>
                    <div className="tg-row-actions">
                      <button
                        type="button"
                        className="tg-btn-primary tg-btn-compact"
                        disabled={busyActionId === req.friendship_id}
                        onClick={() => void handleRespondRequest(req.friendship_id, 'accept')}
                      >
                        <Check size={14} aria-hidden="true" /> Aceptar
                      </button>
                      <button
                        type="button"
                        className="tg-btn-secondary tg-btn-compact"
                        disabled={busyActionId === req.friendship_id}
                        onClick={() => void handleRespondRequest(req.friendship_id, 'reject')}
                      >
                        Rechazar
                      </button>
                    </div>
                  </li>
                ))}
                {overview.outgoing_requests.map((req) => (
                  <li key={req.friendship_id} className="tg-request-row">
                    <span className="tg-row-person">
                      <ClientAvatarBadge name={req.display_name} avatarUrl={req.avatar_url} size="sm" />
                      <span>
                        <strong>{req.display_name}</strong>
                        <small>Pendiente de aceptar</small>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="tg-btn-secondary tg-btn-compact"
                      disabled={busyActionId === req.friendship_id || req.friendship_id.startsWith('pending-')}
                      onClick={() => void handleRespondRequest(req.friendship_id, 'cancel')}
                    >
                      Cancelar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {overview.invited_suggestions.length > 0 && (
            <section className="tg-card" aria-label="Personas invitadas en CoachConnect">
              <header className="tg-card-head">
                <h3>Personas invitadas en CoachConnect</h3>
              </header>
              <ul className="tg-request-list">
                {overview.invited_suggestions.map((person) => (
                  <li key={person.user_id} className="tg-request-row">
                    <span className="tg-row-person">
                      <ClientAvatarBadge name={person.display_name} avatarUrl={person.avatar_url} size="sm" />
                      <strong>{person.display_name}</strong>
                    </span>
                    <button
                      type="button"
                      className="tg-btn-secondary tg-btn-compact"
                      disabled={busyActionId === person.user_id}
                      onClick={() => void handleConnectInvited(person.user_id)}
                    >
                      <UserPlus size={14} aria-hidden="true" /> Conectar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="tg-section-block" aria-label="Lista de amigos">
            <header className="tg-section-head">
              <h3>Tus amigos</h3>
              {overview.friends.length > 0 && (
                <span className="tg-meta-inline">{overview.friends.length}</span>
              )}
            </header>

            {overview.friends.length === 0 ? (
              <div className="tg-empty-card">
                <Users size={22} aria-hidden="true" />
                <h4>Todavía no tienes conexiones</h4>
                <p>Comparte tu código de amistad o pega el de un amigo para ver vuestra actividad juntos.</p>
              </div>
            ) : (
              <div className="tg-friends-grid">
                {overview.friends.map((friend) => {
                  const p = friend.preview
                  return (
                    <button
                      key={friend.friendship_id}
                      type="button"
                      className="tg-friend-card"
                      onClick={() =>
                        setSelectedFriend({
                          userId: friend.user_id,
                          friendshipId: friend.friendship_id,
                          displayName: friend.display_name,
                        })
                      }
                    >
                      <div className="tg-friend-top">
                        <ClientAvatarBadge name={friend.display_name} avatarUrl={friend.avatar_url} size="md" />
                        <div className="tg-friend-name">
                          <strong>{friend.display_name}</strong>
                          {p.top_discipline && <span>{p.top_discipline}</span>}
                        </div>
                        <ChevronRight size={17} className="tg-friend-chevron" aria-hidden="true" />
                      </div>

                      <div className="tg-friend-stats">
                        {p.locked ? (
                          <span className="tg-friend-locked">
                            <Lock size={13} aria-hidden="true" /> Estadísticas en nivel Conector
                          </span>
                        ) : p.sessions === null && p.hours === null && p.current_streak_weeks === null ? (
                          <span className="tg-friend-locked">
                            <EyeOff size={13} aria-hidden="true" /> Actividad en privado
                          </span>
                        ) : (
                          <>
                            {p.sessions !== null && (
                              <span>
                                <Activity size={13} aria-hidden="true" /> {p.sessions}{' '}
                                {p.sessions === 1 ? 'sesión' : 'sesiones'}
                              </span>
                            )}
                            {p.hours !== null && (
                              <span>
                                <Clock size={13} aria-hidden="true" /> {formatNum(p.hours)} h
                              </span>
                            )}
                            {p.current_streak_weeks !== null && (
                              <span>
                                <Flame size={13} aria-hidden="true" /> {p.current_streak_weeks} sem.
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {overview.friends.length > 0 && (
            overview.unlocks.can_compare_friends && overview.friend_comparison ? (
              <ComparisonBoard
                title="Comparativa entre amigos"
                comparison={overview.friend_comparison}
                currentUserId={userId}
                onSelectFriend={(fid) => {
                  const found = friendByUserId.get(fid)
                  if (found) {
                    setSelectedFriend({
                      userId: found.user_id,
                      friendshipId: found.friendship_id,
                      displayName: found.display_name,
                    })
                  }
                }}
              />
            ) : (
              <LockedFeaturePreview
                title="Estadísticas y comparativas"
                requirement="Conector (1 invitación)"
                remainingLabel="Consigue 1 invitación completada para ver la actividad de tus amigos y crear grupos privados."
                highlights={[
                  'Actividad mensual, horas y rachas de tus amigos',
                  'Comparativa respetando la privacidad de cada persona',
                  'Creación de grupos privados con tus conexiones',
                ]}
                actionTo="/cuenta/recompensas"
                actionLabel="Ver invitaciones"
              />
            )
          )}
        </div>
      )}

      {mainTab === 'groups' && (
        <div className="tg-stack">
          {overview.group_invitations.length > 0 && (
            <section className="tg-card" aria-label="Invitaciones a grupos privados">
              <header className="tg-card-head">
                <h3>Invitaciones a grupos</h3>
              </header>
              <ul className="tg-request-list">
                {overview.group_invitations.map((inv) => (
                  <li key={inv.group_id} className="tg-request-row">
                    <div>
                      <strong>{inv.group_name}</strong>
                      <small>Invitación de {inv.invited_by_name}</small>
                    </div>
                    <div className="tg-row-actions">
                      <button
                        type="button"
                        className="tg-btn-primary tg-btn-compact"
                        disabled={busyActionId === inv.group_id}
                        onClick={() => void handleRespondGroupInvite(inv.group_id, 'accept')}
                      >
                        <Check size={14} aria-hidden="true" /> Unirme
                      </button>
                      <button
                        type="button"
                        className="tg-btn-secondary tg-btn-compact"
                        disabled={busyActionId === inv.group_id}
                        onClick={() => void handleRespondGroupInvite(inv.group_id, 'decline')}
                      >
                        Rechazar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="tg-groups-toolbar">
            <div className="tg-group-pills" role="tablist" aria-label="Tus grupos privados">
              {overview.groups.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedGroupId === grp.id}
                  className={`tg-group-pill${selectedGroupId === grp.id ? ' is-active' : ''}`}
                  onMouseEnter={() => void prefetchTogetherGroupDetail(grp.id).catch(() => undefined)}
                  onFocus={() => void prefetchTogetherGroupDetail(grp.id).catch(() => undefined)}
                  onClick={() => setSelectedGroupId(grp.id)}
                >
                  <span>{grp.name}</span>
                  <small>{grp.member_count}</small>
                </button>
              ))}
            </div>

            {overview.unlocks.can_create_groups && (
              <button
                type="button"
                className="tg-btn-primary tg-btn-compact"
                onClick={() => setShowCreateGroup((v) => !v)}
              >
                <Plus size={15} aria-hidden="true" /> Nuevo grupo
              </button>
            )}
          </div>

          {showCreateGroup && overview.unlocks.can_create_groups && (
            <form className="tg-card tg-form-card" onSubmit={handleCreateGroup}>
              <header className="tg-card-head">
                <h3>Crear grupo privado</h3>
                <button
                  type="button"
                  className="tg-icon-btn"
                  aria-label="Cerrar formulario de grupo"
                  onClick={() => setShowCreateGroup(false)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </header>
              <div className="tg-form-grid">
                <label className="tg-field">
                  <span>Nombre del grupo</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="Ej. Entreno de mañanas"
                  />
                </label>
                <label className="tg-field">
                  <span>Descripción (opcional)</span>
                  <input
                    type="text"
                    maxLength={240}
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="Objetivo o disciplina habitual"
                  />
                </label>
              </div>

              {overview.friends.length > 0 && (
                <fieldset className="tg-checkbox-fieldset">
                  <legend>Invitar amigos</legend>
                  <div className="tg-check-grid">
                    {overview.friends.map((friend) => {
                      const checked = groupSelectedFriends.includes(friend.user_id)
                      return (
                        <label key={friend.user_id} className={`tg-check-chip${checked ? ' is-checked' : ''}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setGroupSelectedFriends((prev) =>
                                checked ? prev.filter((id) => id !== friend.user_id) : [...prev, friend.user_id],
                              )
                            }
                          />
                          <span>{friend.display_name}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              <div className="tg-form-actions">
                <button type="submit" className="tg-btn-primary" disabled={creatingGroup || groupName.trim().length < 2}>
                  {creatingGroup ? 'Creando…' : 'Crear grupo'}
                </button>
                <button type="button" className="tg-btn-secondary" onClick={() => setShowCreateGroup(false)}>
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {overview.groups.length === 0 ? (
            overview.unlocks.can_create_groups ? (
              <div className="tg-empty-card">
                <Users size={22} aria-hidden="true" />
                <h4>Todavía no perteneces a ningún grupo</h4>
                <p>Crea un grupo privado con tus amigos para seguir vuestra actividad, fijar retos o generar un Wrapped juntos.</p>
                {!showCreateGroup && (
                  <button type="button" className="tg-btn-primary" onClick={() => setShowCreateGroup(true)}>
                    <Plus size={15} aria-hidden="true" /> Crear primer grupo
                  </button>
                )}
              </div>
            ) : (
              <LockedFeaturePreview
                title="Grupos privados"
                requirement="Conector (1 invitación)"
                remainingLabel="Puedes aceptar invitaciones a grupos de tus amigos desde hoy. Alcanza 1 invitación completada para crear los tuyos."
                highlights={[
                  'Grupos privados sin límite de integrantes',
                  'Comparativas respetando los permisos de cada miembro',
                  'Participación en retos y Wrapped colectivo del grupo',
                ]}
                actionTo="/cuenta/recompensas"
                actionLabel="Ver invitaciones"
              />
            )
          ) : groupLoading && groupDetail?.group.id !== selectedGroupId ? (
            <div className="tg-loading" role="status">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              <span>Cargando grupo…</span>
            </div>
          ) : groupDetail ? (
            <div className="tg-stack">
              <section className="tg-card tg-group-header-card">
                <div className="tg-group-head-top">
                  <div>
                    <h3>{groupDetail.group.name}</h3>
                    {groupDetail.group.description && (
                      <p className="tg-group-desc">{groupDetail.group.description}</p>
                    )}
                  </div>
                  <div className="tg-row-actions">
                    {groupDetail.invitable_friends.length > 0 && (
                      <button
                        type="button"
                        className="tg-btn-secondary tg-btn-compact"
                        onClick={() => setShowInviteForm((v) => !v)}
                      >
                        <UserPlus size={14} aria-hidden="true" /> Invitar amigos
                      </button>
                    )}
                    {!confirmLeaveGroup ? (
                      <button
                        type="button"
                        className="tg-icon-btn"
                        aria-label={`Salir del grupo ${groupDetail.group.name}`}
                        title="Salir del grupo"
                        onClick={() => setConfirmLeaveGroup(true)}
                      >
                        <LogOut size={15} aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="tg-inline-leave">
                        <button
                          type="button"
                          className="tg-btn-danger tg-btn-compact"
                          disabled={busyActionId === groupDetail.group.id}
                          onClick={() => void handleLeaveGroup()}
                        >
                          Salir del grupo
                        </button>
                        <button
                          type="button"
                          className="tg-btn-secondary tg-btn-compact"
                          onClick={() => setConfirmLeaveGroup(false)}
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="tg-members-row" aria-label="Integrantes del grupo">
                  {groupDetail.members.map((m) => {
                    const canOpenSocial = !m.is_me && m.is_friend
                    if (canOpenSocial) {
                      const f = friendByUserId.get(m.user_id)
                      return (
                        <button
                          key={m.user_id}
                          type="button"
                          className="tg-member-chip is-clickable"
                          onClick={() =>
                            setSelectedFriend({
                              userId: m.user_id,
                              friendshipId: f?.friendship_id,
                              displayName: m.display_name,
                            })
                          }
                        >
                          <ClientAvatarBadge name={m.display_name} avatarUrl={m.avatar_url} size="sm" />
                          <span>{m.display_name}</span>
                        </button>
                      )
                    }
                    return (
                      <span
                        key={m.user_id}
                        className="tg-member-chip"
                        title={m.is_me ? 'Tú' : 'No sois amigos directos: su perfil social permanece privado'}
                      >
                        <ClientAvatarBadge name={m.display_name} avatarUrl={m.avatar_url} size="sm" />
                        <span>
                          {m.display_name}
                          {m.is_me ? ' (tú)' : ''}
                        </span>
                        {!m.is_me && <Lock size={12} className="tg-member-lock" aria-hidden="true" />}
                      </span>
                    )
                  })}
                  {groupDetail.invited_members.map((inv) => (
                    <span
                      key={`invited-${inv.user_id}`}
                      className="tg-member-chip is-invited"
                      title="Invitación enviada, pendiente de aceptar"
                    >
                      <ClientAvatarBadge name={inv.display_name} avatarUrl={inv.avatar_url} size="sm" />
                      <span>{inv.display_name}</span>
                      <span className="tg-member-pending">
                        <Clock size={11} aria-hidden="true" /> Pendiente
                      </span>
                    </span>
                  ))}
                </div>

                {showInviteForm && groupDetail.invitable_friends.length > 0 && (
                  <form className="tg-inline-invite-form" onSubmit={handleInviteToGroup}>
                    <div className="tg-check-grid">
                      {groupDetail.invitable_friends.map((friend) => {
                        const checked = inviteSelection.includes(friend.user_id)
                        return (
                          <label key={friend.user_id} className={`tg-check-chip${checked ? ' is-checked' : ''}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setInviteSelection((prev) =>
                                  checked ? prev.filter((id) => id !== friend.user_id) : [...prev, friend.user_id],
                                )
                              }
                            />
                            <span>{friend.display_name}</span>
                          </label>
                        )
                      })}
                    </div>
                    <div className="tg-form-actions">
                      <button
                        type="submit"
                        className="tg-btn-primary tg-btn-compact"
                        disabled={invitingFriends || inviteSelection.length === 0}
                      >
                        {invitingFriends ? 'Invitando…' : 'Enviar invitaciones'}
                      </button>
                      <button
                        type="button"
                        className="tg-btn-secondary tg-btn-compact"
                        onClick={() => setShowInviteForm(false)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                <div className="tg-subtabs" role="tablist" aria-label="Vistas del grupo">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={groupSubTab === 'comparison'}
                    className={groupSubTab === 'comparison' ? 'is-active' : ''}
                    onClick={() => setGroupSubTab('comparison')}
                  >
                    <BarChart3 size={14} aria-hidden="true" /> Comparativa
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={groupSubTab === 'challenges'}
                    className={groupSubTab === 'challenges' ? 'is-active' : ''}
                    onClick={() => setGroupSubTab('challenges')}
                  >
                    <Target size={14} aria-hidden="true" /> Objetivos y retos ({groupDetail.challenges.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={groupSubTab === 'wrapped'}
                    className={groupSubTab === 'wrapped' ? 'is-active' : ''}
                    onClick={() => setGroupSubTab('wrapped')}
                  >
                    <Trophy size={14} aria-hidden="true" /> Wrapped colectivo ({groupDetail.wrapped_editions.length})
                  </button>
                </div>
              </section>

              {groupSubTab === 'comparison' && (
                <ComparisonBoard
                  title="Actividad del grupo"
                  comparison={groupDetail.comparison}
                  currentUserId={userId}
                  onSelectFriend={(uid) => {
                    const f = friendByUserId.get(uid)
                    if (f) {
                      setSelectedFriend({
                        userId: f.user_id,
                        friendshipId: f.friendship_id,
                        displayName: f.display_name,
                      })
                    }
                  }}
                />
              )}

              {groupSubTab === 'challenges' && (
                <div className="tg-stack">
                  <div className="tg-section-head">
                    <h3>Objetivos y retos</h3>
                    {groupDetail.unlocks.can_create_challenges && (
                      <button
                        type="button"
                        className="tg-btn-primary tg-btn-compact"
                        onClick={() => setShowCreateChallenge((v) => !v)}
                      >
                        <Plus size={14} aria-hidden="true" /> Nuevo objetivo o reto
                      </button>
                    )}
                  </div>

                  {showCreateChallenge && groupDetail.unlocks.can_create_challenges && (
                    <form className="tg-card tg-form-card" onSubmit={handleCreateChallenge}>
                      <div className="tg-form-grid">
                        <label className="tg-field tg-field-span">
                          <span>Título</span>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={80}
                            value={chTitle}
                            onChange={(e) => setChTitle(e.target.value)}
                            placeholder="Ej. 20 sesiones este mes"
                          />
                        </label>
                        <label className="tg-field">
                          <span>Tipo</span>
                          <select value={chMode} onChange={(e) => setChMode(e.target.value as 'team' | 'individual')}>
                            <option value="team">Objetivo conjunto del grupo</option>
                            <option value="individual">Reto individual dentro del grupo</option>
                          </select>
                        </label>
                        <label className="tg-field">
                          <span>Métrica</span>
                          <select
                            value={chMetric}
                            onChange={(e) => setChMetric(e.target.value as 'sessions' | 'hours' | 'streak_weeks')}
                          >
                            <option value="sessions">Sesiones completadas</option>
                            <option value="hours">Horas entrenadas</option>
                            <option value="streak_weeks">Semanas seguidas de constancia</option>
                          </select>
                        </label>
                        <label className="tg-field">
                          <span>Meta ({METRIC_LABELS[chMetric].unit})</span>
                          <input
                            type="number"
                            required
                            min={1}
                            max={10000}
                            step={chMetric === 'hours' ? '0.5' : '1'}
                            value={chTarget}
                            onChange={(e) => setChTarget(e.target.value)}
                          />
                        </label>
                        <label className="tg-field">
                          <span>Inicio</span>
                          <input
                            type="date"
                            required
                            value={chStart}
                            onChange={(e) => setChStart(e.target.value)}
                          />
                        </label>
                        <label className="tg-field">
                          <span>Fin (máx. 365 días)</span>
                          <input
                            type="date"
                            required
                            value={chEnd}
                            onChange={(e) => setChEnd(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="tg-form-actions">
                        <button type="submit" className="tg-btn-primary" disabled={creatingChallenge || chTitle.trim().length < 2}>
                          {creatingChallenge ? 'Guardando…' : 'Crear'}
                        </button>
                        <button type="button" className="tg-btn-secondary" onClick={() => setShowCreateChallenge(false)}>
                          Cancelar
                        </button>
                      </div>
                    </form>
                  )}

                  {!groupDetail.unlocks.can_create_challenges && (
                    <LockedFeaturePreview
                      title="Objetivos y retos privados"
                      requirement="Compañero (3 invitaciones)"
                      remainingLabel={`Te ${
                        Math.max(1, 3 - groupDetail.unlocks.qualified_invites) === 1
                          ? 'falta 1 invitación completada'
                          : `faltan ${Math.max(1, 3 - groupDetail.unlocks.qualified_invites)} invitaciones completadas`
                      } para crear tus propios retos. Puedes participar en los que creen tus amigos.`}
                      highlights={[
                        'Objetivos conjuntos de grupo o retos individuales',
                        'Sesiones, horas entrenadas o semanas de constancia',
                        'Progreso calculado solo con métricas autorizadas',
                      ]}
                      actionTo="/cuenta/recompensas"
                      actionLabel="Ver invitaciones"
                    />
                  )}

                  {groupDetail.challenges.length === 0 ? (
                    <div className="tg-empty-card">
                      <Target size={22} aria-hidden="true" />
                      <h4>No hay objetivos ni retos activos</h4>
                      <p>Cuando alguien del grupo con nivel Compañero cree un objetivo o reto, aparecerá aquí.</p>
                    </div>
                  ) : (
                    groupDetail.challenges.map((ch) => {
                      const meta = METRIC_LABELS[ch.metric]
                      const canArchive = ch.created_by === userId || groupDetail.group.my_role === 'owner'
                      return (
                        <article key={ch.id} className="tg-card tg-challenge-card">
                          <header className="tg-card-head">
                            <div>
                              <div className="tg-challenge-title-row">
                                <h4>{ch.title}</h4>
                                <span className="tg-tag">
                                  {ch.mode === 'team' ? 'Objetivo conjunto' : 'Reto individual'}
                                </span>
                              </div>
                              <div className="tg-challenge-meta">
                                <span>
                                  {formatShortDate(ch.start_date)} – {formatShortDate(ch.end_date)}
                                </span>
                                <span>
                                  Meta: {formatNum(ch.target_value)} {meta.unit}
                                </span>
                                <span>
                                  Aportan {ch.sharing_members_count} de {ch.eligible_members_count}
                                </span>
                              </div>
                            </div>
                            {canArchive && (
                              <button
                                type="button"
                                className="tg-icon-btn"
                                aria-label={`Archivar ${ch.title}`}
                                disabled={busyActionId === ch.id}
                                onClick={() => void handleArchiveChallenge(ch.id)}
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </button>
                            )}
                          </header>

                          {ch.mode === 'team' && ch.team_current != null && (
                            <div className="tg-team-progress">
                              <div className="tg-bar-row-top">
                                <span>Progreso del grupo</span>
                                <strong>
                                  {formatNum(ch.team_current)} / {formatNum(ch.target_value)} {meta.unit} (
                                  {ch.team_progress_percent ?? 0} %)
                                </strong>
                              </div>
                              <div className="tg-progress-track is-thick" aria-hidden="true">
                                <span
                                  className="tg-progress-fill is-self"
                                  style={{ width: `${ch.team_progress_percent ?? 0}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <ul className="tg-bar-list">
                            {ch.participants.map((p) => (
                              <li key={p.user_id} className={`tg-bar-row${!p.shared ? ' is-private' : ''}`}>
                                <div className="tg-bar-row-top">
                                  <span className="tg-row-person">
                                    <ClientAvatarBadge name={p.display_name} avatarUrl={p.avatar_url} size="sm" />
                                    <span>
                                      {p.display_name}
                                      {p.member_status !== 'active' && (
                                        <small className="tg-frozen-tag">Baja</small>
                                      )}
                                    </span>
                                  </span>
                                  <strong className="tg-bar-value">
                                    {!p.shared || p.value == null ? (
                                      <>
                                        <EyeOff size={13} aria-hidden="true" /> Privado
                                      </>
                                    ) : (
                                      <>
                                        {p.completed && <Check size={14} className="tg-done-check" aria-hidden="true" />}
                                        {formatNum(p.value)} {meta.unit}
                                      </>
                                    )}
                                  </strong>
                                </div>
                                {ch.mode === 'individual' && (
                                  <div className="tg-progress-track" aria-hidden="true">
                                    {p.shared && (
                                      <span
                                        className={`tg-progress-fill${p.user_id === userId ? ' is-self' : ''}`}
                                        style={{ width: `${p.progress_percent ?? 0}%` }}
                                      />
                                    )}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </article>
                      )
                    })
                  )}
                </div>
              )}

              {groupSubTab === 'wrapped' && (
                <div className="tg-stack">
                  <div className="tg-section-head">
                    <h3>Wrapped colectivo</h3>
                    {groupDetail.unlocks.can_generate_wrapped && (
                      <button
                        type="button"
                        className="tg-btn-primary tg-btn-compact"
                        onClick={() => setShowWrappedForm((v) => !v)}
                      >
                        <Trophy size={14} aria-hidden="true" /> Generar Wrapped
                      </button>
                    )}
                  </div>

                  {showWrappedForm && groupDetail.unlocks.can_generate_wrapped && (
                    <form className="tg-card tg-form-card" onSubmit={handleGenerateWrapped}>
                      <div className="tg-pill-group" role="group" aria-label="Elegir periodo">
                        <button
                          type="button"
                          className={wrappedPreset === 'year' ? 'is-active' : ''}
                          onClick={() => applyWrappedPreset('year')}
                        >
                          Año actual
                        </button>
                        <button
                          type="button"
                          className={wrappedPreset === '90d' ? 'is-active' : ''}
                          onClick={() => applyWrappedPreset('90d')}
                        >
                          Últimos 90 días
                        </button>
                        <button
                          type="button"
                          className={wrappedPreset === 'custom' ? 'is-active' : ''}
                          onClick={() => applyWrappedPreset('custom')}
                        >
                          Personalizado
                        </button>
                      </div>
                      <div className="tg-form-grid">
                        <label className="tg-field tg-field-span">
                          <span>Nombre del resumen</span>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={60}
                            value={wrappedLabel}
                            onChange={(e) => setWrappedLabel(e.target.value)}
                          />
                        </label>
                        <label className="tg-field">
                          <span>Desde</span>
                          <input
                            type="date"
                            required
                            value={wrappedStart}
                            onChange={(e) => {
                              setWrappedPreset('custom')
                              setWrappedStart(e.target.value)
                            }}
                          />
                        </label>
                        <label className="tg-field">
                          <span>Hasta</span>
                          <input
                            type="date"
                            required
                            value={wrappedEnd}
                            onChange={(e) => {
                              setWrappedPreset('custom')
                              setWrappedEnd(e.target.value)
                            }}
                          />
                        </label>
                      </div>
                      <div className="tg-form-actions">
                        <button type="submit" className="tg-btn-primary" disabled={generatingWrapped}>
                          {generatingWrapped ? 'Generando…' : 'Generar Wrapped colectivo'}
                        </button>
                        <button type="button" className="tg-btn-secondary" onClick={() => setShowWrappedForm(false)}>
                          Cancelar
                        </button>
                      </div>
                    </form>
                  )}

                  {groupDetail.wrapped_editions.length > 1 && (
                    <div className="tg-pill-group" role="tablist" aria-label="Ediciones de Wrapped colectivo">
                      {groupDetail.wrapped_editions.map((ed) => (
                        <button
                          key={ed.id}
                          type="button"
                          role="tab"
                          aria-selected={currentWrapped?.id === ed.id}
                          className={currentWrapped?.id === ed.id ? 'is-active' : ''}
                          onClick={() => setActiveWrappedId(ed.id)}
                        >
                          {ed.period_label}
                        </button>
                      ))}
                    </div>
                  )}

                  {currentWrapped ? (
                    <CollectiveWrappedView edition={currentWrapped} />
                  ) : !groupDetail.unlocks.can_generate_wrapped ? (
                    <LockedFeaturePreview
                      title="CoachConnect Together Wrapped"
                      requirement="Impulsor (10 invitaciones)"
                      remainingLabel={`Te ${
                        Math.max(1, 10 - groupDetail.unlocks.qualified_invites) === 1
                          ? 'falta 1 invitación completada'
                          : `faltan ${Math.max(1, 10 - groupDetail.unlocks.qualified_invites)} invitaciones completadas`
                      } para generarlo bajo demanda. Si otro miembro con nivel Impulsor lo crea, podrás verlo aquí.`}
                      highlights={[
                        'Resumen colectivo por periodo con las métricas autorizadas',
                        'Evolución mensual y disciplinas destacadas del grupo',
                        'Respeta siempre los permisos de privacidad de cada persona',
                      ]}
                      actionTo="/cuenta/recompensas"
                      actionLabel="Ver invitaciones"
                    />
                  ) : (
                    <div className="tg-empty-card">
                      <Trophy size={22} aria-hidden="true" />
                      <h4>Aún no hay ningún Wrapped en este grupo</h4>
                      <p>Genera un resumen colectivo del año o de los últimos 90 días cuando quieras.</p>
                      {!showWrappedForm && (
                        <button type="button" className="tg-btn-primary" onClick={() => setShowWrappedForm(true)}>
                          <Trophy size={15} aria-hidden="true" /> Generar primer Wrapped
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      {selectedFriend && (
        <FriendSocialProfileModal
          friendUserId={selectedFriend.userId}
          friendshipId={selectedFriend.friendshipId}
          friendName={selectedFriend.displayName}
          onRemoveFriend={selectedFriend.friendshipId ? handleRemoveFriend : undefined}
          onOpenGroup={(gid) => {
            setSelectedGroupId(gid)
            setMainTab('groups')
          }}
          onClose={() => setSelectedFriend(null)}
        />
      )}
    </div>
  )
}
