import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ArrowRight, Check, Lock, Sparkles, type LucideIcon } from 'lucide-react'
import './StatsVisualKit.css'

export type ProgressionStop = {
  key: string | number
  threshold: number
  shortLabel: string
  title: string
  subtitle?: string
  reached: boolean
  icon: LucideIcon
  features?: string[]
  actionTo?: string
  actionLabel?: string
}

export function ProgressionRail({
  title,
  counterLabel,
  currentValue,
  unitSingular,
  unitPlural,
  stops,
  subtitle,
}: {
  title: string
  counterLabel: string
  currentValue: number
  unitSingular: string
  unitPlural: string
  stops: ProgressionStop[]
  subtitle?: string
}) {
  const headingId = useId()
  const detailId = useId()
  const nextStop = stops.find((stop) => !stop.reached)
  const [selectedKey, setSelectedKey] = useState<string | number | null>(null)

  const activeStop =
    stops.find((stop) => stop.key === selectedKey) ??
    nextStop ??
    stops[stops.length - 1]

  const upperIndex = stops.findIndex((stop) => stop.threshold > currentValue)
  let fillPercent = 100
  if (stops.length <= 1) {
    fillPercent = stops[0]?.reached ? 100 : 0
  } else if (upperIndex === 0) {
    fillPercent = 0
  } else if (upperIndex > 0) {
    const lower = stops[upperIndex - 1].threshold
    const upper = stops[upperIndex].threshold
    const fraction = upper > lower ? Math.max(0, Math.min(1, (currentValue - lower) / (upper - lower))) : 0
    fillPercent = ((upperIndex - 1 + fraction) / (stops.length - 1)) * 100
  }

  return (
    <section className="svk-rail-card" aria-labelledby={headingId}>
      <header className="svk-rail-head">
        <div>
          <h3 id={headingId}>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <span className="svk-rail-counter">{counterLabel}</span>
      </header>

      <div className="svk-rail-wrap" style={{ '--svk-cols': stops.length } as React.CSSProperties}>
        <div
          className="svk-rail-track"
          role="progressbar"
          aria-valuenow={Math.round(fillPercent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progreso de ${title}`}
        >
          <span className="svk-rail-fill" style={{ width: `${fillPercent}%` }} />
        </div>

        <ol className="svk-rail-nodes" role="list">
          {stops.map((stop) => {
            const Icon = stop.icon
            const isNext = stop === nextStop
            const isSelected = activeStop?.key === stop.key
            const remaining = Math.max(0, stop.threshold - currentValue)
            return (
              <li key={stop.key} className={`svk-rail-step${stop.reached ? ' is-reached' : ''}`}>
                <button
                  type="button"
                  className={`svk-node${stop.reached ? ' is-reached' : ''}${isNext ? ' is-next' : ''}${isSelected ? ' is-selected' : ''}`}
                  aria-pressed={isSelected}
                  aria-describedby={isSelected ? detailId : undefined}
                  onClick={() => setSelectedKey(stop.key)}
                >
                  <span className="svk-node-medallion" aria-hidden="true">
                    <Icon />
                    {stop.reached && <Check className="svk-node-check" />}
                  </span>
                  <span className="svk-node-meta">
                    <strong className="svk-node-threshold">{stop.shortLabel}</strong>
                    <span className="svk-node-title">{stop.title}</span>
                  </span>
                </button>
                {isSelected && (
                  <div id={detailId} className="svk-rail-inspector" aria-live="polite">
                    <div className="svk-inspector-body">
                      <div className="svk-inspector-head">
                        <strong>{stop.title}</strong>
                        {stop.subtitle && <span className="svk-inspector-sub">{stop.subtitle}</span>}
                      </div>
                      {stop.features && stop.features.length > 0 && (
                        <ul className="svk-inspector-chips">
                          {stop.features.map((feat) => (
                            <li key={feat}>{feat}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="svk-inspector-side">
                      <span className={`svk-status-pill${stop.reached ? ' is-unlocked' : isNext ? ' is-next' : ''}`}>
                        {stop.reached ? (
                          <><Check aria-hidden="true" /> Desbloqueado</>
                        ) : remaining > 0 ? (
                          <><Lock aria-hidden="true" /> {remaining === 1 ? `Falta 1 ${unitSingular}` : `Faltan ${remaining} ${unitPlural}`}</>
                        ) : (
                          <><Sparkles aria-hidden="true" /> Disponible</>
                        )}
                      </span>
                      {stop.actionTo && stop.actionLabel && (
                        <Link className="svk-inspector-link" to={stop.actionTo}>
                          {stop.actionLabel} <ArrowRight aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

export function MetricStatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = 'lime',
  locked = false,
}: {
  label: string
  value: string
  sub?: string
  icon: LucideIcon
  accent?: 'lime' | 'blue' | 'gold' | 'violet' | 'neutral'
  locked?: boolean
}) {
  return (
    <article className={`svk-kpi svk-kpi-${accent}${locked ? ' is-locked' : ''}`}>
      <div className="svk-kpi-top">
        <span className="svk-kpi-label">{label}</span>
        <span className="svk-kpi-icon" aria-hidden="true">
          {locked ? <Lock /> : <Icon />}
        </span>
      </div>
      <strong className="svk-kpi-value">{value}</strong>
      {sub && <small className="svk-kpi-sub">{sub}</small>}
    </article>
  )
}

export type TrendPoint = Record<string, string | number | null | undefined>

export function MonthlyTrendChart({
  title,
  subtitle,
  data,
  xKey = 'label',
  seriesKey,
  seriesLabel,
  variant = 'area',
  valueFormatter,
  controls,
  emptyCopy = 'Todavía no hay datos en este periodo.',
}: {
  title: string
  subtitle?: string
  data: TrendPoint[]
  xKey?: string
  seriesKey: string
  seriesLabel: string
  variant?: 'area' | 'bar'
  valueFormatter?: (value: number) => string
  controls?: ReactNode
  emptyCopy?: string
}) {
  const gradientId = useId().replace(/:/g, '')
  const hasValues = data.some((point) => Number(point[seriesKey] ?? 0) > 0)
  const formatVal = (val: unknown) => {
    const num = Number(val ?? 0)
    return valueFormatter ? valueFormatter(num) : String(num)
  }

  return (
    <section className="svk-chart-card">
      <header className="svk-chart-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {controls && <div className="svk-chart-controls">{controls}</div>}
      </header>
      {!hasValues ? (
        <div className="svk-chart-empty" role="status">{emptyCopy}</div>
      ) : (
        <div className="svk-chart-box">
          <ResponsiveContainer width="100%" height={240}>
            {variant === 'area' ? (
              <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id={`svkGrad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--acid-deep)" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="var(--acid-deep)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey={xKey}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--acid-deep)', strokeWidth: 1, strokeDasharray: '4 4' }}
                  contentStyle={{
                    background: 'var(--surface-raised)',
                    border: '1px solid var(--line)',
                    borderRadius: '10px',
                    color: 'var(--ink)',
                    fontSize: '13px',
                  }}
                  formatter={(value) => [formatVal(value), seriesLabel]}
                />
                <Area
                  type="monotone"
                  dataKey={seriesKey}
                  stroke="var(--acid-deep)"
                  strokeWidth={2.5}
                  fill={`url(#svkGrad-${gradientId})`}
                  activeDot={{ r: 5, fill: 'var(--acid)', stroke: 'var(--ink)', strokeWidth: 2 }}
                  isAnimationActive
                />
              </AreaChart>
            ) : (
              <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey={xKey}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'var(--muted)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'color-mix(in srgb, var(--acid) 14%, transparent)' }}
                  contentStyle={{
                    background: 'var(--surface-raised)',
                    border: '1px solid var(--line)',
                    borderRadius: '10px',
                    color: 'var(--ink)',
                    fontSize: '13px',
                  }}
                  formatter={(value) => [formatVal(value), seriesLabel]}
                />
                <Bar
                  dataKey={seriesKey}
                  fill="var(--acid-deep)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}

export function RankedBreakdownList({
  title,
  subtitle,
  items,
  emptyCopy = 'Sin datos suficientes todavía.',
}: {
  title: string
  subtitle?: string
  items: Array<{
    key: string
    label: string
    valueLabel: string
    meta?: string
    percent: number
  }>
  emptyCopy?: string
}) {
  return (
    <section className="svk-chart-card">
      <header className="svk-chart-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </header>
      {items.length === 0 ? (
        <div className="svk-chart-empty" role="status">{emptyCopy}</div>
      ) : (
        <ul className="svk-ranked-list">
          {items.map((item) => (
            <li key={item.key}>
              <div className="svk-ranked-row">
                <div className="svk-ranked-labels">
                  <strong>{item.label}</strong>
                  {item.meta && <span>{item.meta}</span>}
                </div>
                <strong className="svk-ranked-val">{item.valueLabel}</strong>
              </div>
              <div className="svk-bar-track" aria-hidden="true">
                <span
                  className="svk-bar-fill"
                  style={{ width: `${Math.max(4, Math.min(100, item.percent))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function LockedFeaturePreview({
  title,
  requirement,
  remainingLabel,
  highlights,
  actionTo = '/reservas',
  actionLabel = 'Ir a mis entrenamientos',
}: {
  title: string
  requirement: string
  remainingLabel: string
  highlights: string[]
  actionTo?: string
  actionLabel?: string
}) {
  return (
    <section className="svk-locked-card" aria-label={title}>
      <div className="svk-locked-backdrop" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="svk-locked-content">
        <span className="svk-locked-badge">
          <Lock aria-hidden="true" /> {requirement}
        </span>
        <h3>{title}</h3>
        <p className="svk-locked-remaining">{remainingLabel}</p>
        <ul className="svk-locked-highlights">
          {highlights.map((item) => (
            <li key={item}>
              <Sparkles aria-hidden="true" /> {item}
            </li>
          ))}
        </ul>
        <Link className="svk-locked-cta" to={actionTo}>
          {actionLabel} <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

export function AnimatedVoteBar({
  label,
  description,
  percent,
  weightedVotes,
  rawVotes,
  selected,
  leading,
  interactive,
  busy,
  onClick,
}: {
  label: string
  description?: string
  percent: number
  weightedVotes: number
  rawVotes: number
  selected: boolean
  leading: boolean
  interactive: boolean
  busy?: boolean
  onClick?: () => void
}) {
  const [mountedPercent, setMountedPercent] = useState(0)
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setMountedPercent(percent))
    return () => window.cancelAnimationFrame(raf)
  }, [percent])

  const formattedWeight = Number.isInteger(weightedVotes)
    ? String(weightedVotes)
    : weightedVotes.toFixed(1).replace('.', ',')

  const body = (
    <>
      <span
        className="svk-vote-fill"
        style={{ width: `${Math.max(0, Math.min(100, mountedPercent))}%` }}
        aria-hidden="true"
      />
      <div className="svk-vote-content">
        <div className="svk-vote-copy">
          <span className="svk-vote-title-row">
            {selected && (
              <span className="svk-vote-check" aria-hidden="true">
                <Check />
              </span>
            )}
            <strong>{label}</strong>
            {selected && <span className="svk-vote-mine-tag">Tu voto</span>}
          </span>
          {description && <small>{description}</small>}
        </div>
        <div className="svk-vote-metrics">
          <strong className="svk-vote-pct">{Math.round(percent)} %</strong>
          <small>
            {formattedWeight} pts · {rawVotes} {rawVotes === 1 ? 'voto' : 'votos'}
          </small>
        </div>
      </div>
    </>
  )

  if (interactive) {
    return (
      <button
        type="button"
        className={`svk-vote-option is-interactive${selected ? ' is-selected' : ''}${leading ? ' is-leading' : ''}`}
        aria-pressed={selected}
        disabled={busy}
        onClick={onClick}
      >
        {body}
      </button>
    )
  }

  return (
    <div className={`svk-vote-option${selected ? ' is-selected' : ''}${leading ? ' is-leading' : ''}`}>
      {body}
    </div>
  )
}
