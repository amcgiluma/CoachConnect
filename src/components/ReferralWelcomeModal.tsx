import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { IconConfetti } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { Button } from './ui/button'
import './ReferralWelcomeModal.css'

export function ReferralWelcomeModal({
  code,
  onClose,
}: {
  code: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="modal-backdrop referral-welcome-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="referral-welcome-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="referral-welcome-title"
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label={t('auth.close')}
        >
          <X />
        </button>

        <div className="referral-welcome-badge" aria-hidden="true">
          <IconConfetti size={28} stroke={1.9} />
        </div>

        <h2 id="referral-welcome-title" ref={headingRef} tabIndex={-1}>
          {t('auth.referralWelcomeTitle')}
        </h2>

        <p className="referral-welcome-text">
          {t('auth.referralWelcomePrefix')}{' '}
          <code className="referral-welcome-code">{code}</code>.
        </p>

        <p className="referral-welcome-note">{t('auth.referralWelcomeNote')}</p>

        <Button type="button" className="full-button referral-welcome-cta" onClick={onClose}>
          {t('auth.referralWelcomeAction')}
        </Button>
      </section>
    </div>
  )
}
