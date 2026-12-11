import { useState, type MouseEvent } from 'react'
import { Check } from 'lucide-react'
import { IconShare2 } from '@tabler/icons-react'
import { toast } from 'sonner'
import { useAuth } from '../auth'
import { buildShareUrl, getCachedReferralCode, prefetchMyReferralState } from '../lib/referrals'

export function ShareReferralButton({
  path,
  title,
  label = 'Compartir',
  ariaLabel,
  compact = false,
  className = '',
  stopPropagation = false,
}: {
  path: string
  title?: string
  label?: string
  ariaLabel?: string
  compact?: boolean
  className?: string
  stopPropagation?: boolean
}) {
  const { user } = useAuth()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  const handleShare = async (event: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      event.preventDefault()
      event.stopPropagation()
    }
    if (busy) return
    setBusy(true)
    try {
      let code: string | null = null
      if (user?.id) {
        const sharingOwnCoachPage = path.startsWith(`/entrenadores/${user.id}`)
        const preferredProgram = sharingOwnCoachPage ? 'coach' : 'client'
        code = getCachedReferralCode(user.id, preferredProgram)
        if (!code) {
          try {
            const state = await prefetchMyReferralState(user.id)
            code = preferredProgram === 'coach'
              ? (state.coach_program?.code ?? state.code)
              : (state.client_program?.code ?? state.code)
          } catch {
            code = null
          }
        }
      }
      const shareUrl = buildShareUrl(path, code)
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try {
          await navigator.share({ title: title || 'CoachConnect', url: shareUrl })
          return
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return
        }
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl)
      }
      setCopied(true)
      toast.success(code ? `Enlace copiado con tu código (${code})` : 'Enlace copiado')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('No se pudo copiar el enlace.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={`share-ref-button${compact ? ' is-compact' : ''}${copied ? ' is-copied' : ''}${className ? ` ${className}` : ''}`}
      onClick={handleShare}
      disabled={busy}
      aria-label={ariaLabel || label}
      title={ariaLabel || label}
    >
      {copied ? <Check size={15} aria-hidden="true" /> : <IconShare2 size={15} stroke={1.9} aria-hidden="true" />}
      {!compact && <span>{copied ? 'Copiado' : label}</span>}
    </button>
  )
}
