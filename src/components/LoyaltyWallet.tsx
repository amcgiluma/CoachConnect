import { BadgeCheck, Wallet } from 'lucide-react'

const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })
const reviewRanks = [
  [1, 'Primera aportación'], [5, 'Colaborador'], [10, 'Colaborador activo'],
  [15, 'Colaborador destacado'], [25, 'Embajador'], [50, 'Embajador veterano'],
  [75, 'Embajador de élite'], [100, 'Leyenda de la comunidad'],
] as const
const reviewAwards = [[10, 5], [25, 10], [50, 15], [100, 25]] as const

export type ClientReward = {
  qualifying_review_count: number
  attended_sessions: number
  review_milestone: number
  tier: 'standard' | 'bronze' | 'silver' | 'gold'
  balance_cents: number
  next_tier_at: number | null
  next_session_credit_cents?: number
}

export function LoyaltyWallet({ reward, tier }: { reward: ClientReward; tier: string }) {
  const count = reward.attended_sessions || 0
  const reviews = reward.qualifying_review_count || 0
  const milestone = reward.review_milestone || 0
  const rank = reviewRanks.filter(([n]) => milestone >= n).at(-1)
  const nextAward = reviewAwards.find(([n]) => milestone < n)
  return <section className={'loyalty-wallet tier-' + reward.tier} id="cliente-rewards" aria-labelledby="loyalty-title">
    <div className="loyalty-balance">
      <h2 id="loyalty-title"><Wallet aria-hidden="true" />Saldo promocional</h2>
      <strong>{money.format((reward.balance_cents || 0) / 100)}</strong>
    </div>
    <div className="loyalty-progress">
      <span className="loyalty-tier"><BadgeCheck aria-hidden="true" />Nivel {tier}</span>
      <span>{count} {count === 1 ? 'sesión asistida' : 'sesiones asistidas'}</span>
      {reward.next_tier_at && <>
        <progress value={count} max={reward.next_tier_at} aria-label="Sesiones para el próximo hito" />
        <small>Próximo hito a las {reward.next_tier_at} sesiones{reward.next_session_credit_cents ? ' · +' + money.format(reward.next_session_credit_cents / 100) : ''}</small>
      </>}
    </div>
    <details className="loyalty-reviews">
      <summary>{reviews} {reviews === 1 ? 'reseña verificada' : 'reseñas verificadas'}{rank && ' · ' + rank[1]}</summary>
      {nextAward && <p>Al llegar a {nextAward[0]} reseñas ganas {money.format(nextAward[1])} de saldo.</p>}
      {milestone >= 100 && <p>Has alcanzado el último hito de la comunidad.</p>}
    </details>
  </section>
}
