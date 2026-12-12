import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../auth'
import { clearMyFeedbackCache } from './ClientAccountPanels'
import { Button } from './ui/button'

export function HelpDialog({ onClose, onSignIn }: { onClose: () => void; onSignIn: () => void }) {
  const { t } = useTranslation()
  const { user, loading } = useAuth()
  const canSend = Boolean(user && !user.is_anonymous)
  const dialog = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLParagraphElement>(null)
  const submissionId = useRef<string | null>(null)
  const [waitMessage, setWaitMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<'help.sendError' | 'help.suggestionSignIn' | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    if (sent) confirmation.current?.focus()
  }, [sent])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const form = new FormData(event.currentTarget)
    const kind = (event.currentTarget.elements.namedItem('kind') as HTMLSelectElement).value
    if (!canSend) {
      setError('help.suggestionSignIn')
      return
    }
    const message = String(form.get('message')).trim()
    const textarea = event.currentTarget.elements.namedItem('message') as HTMLTextAreaElement
    if (!message) {
      textarea.setCustomValidity(t('help.messageRequired'))
      textarea.reportValidity()
      return
    }
    setWaitMessage('')
    setSending(true)
    setError(null)
    try {
      submissionId.current ??= crypto.randomUUID()
      await api('/api/v1/product-feedback', {
        method: 'POST',
        body: JSON.stringify({
          submission_id: submissionId.current,
          kind,
          message,
        }),
      })
      clearMyFeedbackCache()
      window.dispatchEvent(new Event('coachconnect:product-feedback-sent'))
      setSent(true)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) { setWaitMessage(cause.message); return }
      setError(cause instanceof ApiError && cause.status === 401
        ? 'help.suggestionSignIn' : 'help.sendError')
    } finally {
      setSending(false)
    }
  }

  const close = () => {
    dialog.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={dialog}
      className="help-dialog"
      aria-labelledby="help-dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!sending) close()
      }}
    >
      <header>
        <h2 id="help-dialog-title">{t('help.title')}</h2>
        {!sent && (
          <button type="button" className="icon-button" onClick={close} disabled={sending} aria-label={t('help.close')}>
            <X aria-hidden="true" />
          </button>
        )}
      </header>
      <div role="status">{sent && <p ref={confirmation} tabIndex={-1}>{t('help.received')}</p>}</div>
      {sent ? (
        <Button type="button" onClick={close}>{t('help.close')}</Button>
      ) : !canSend ? (
        <div className="feedback-access">
          <p>{t('help.suggestionSignIn')}</p>
          <Button type="button" disabled={loading} onClick={onSignIn}>{t('nav.login')}</Button>
        </div>
      ) : (
        <form
          onSubmit={submit}
          onChange={() => { submissionId.current = null }}
          aria-busy={sending}
        >
          <fieldset disabled={sending}>
            <label>
              {t('help.kind')}
              <select name="kind" defaultValue="problem">
                <option value="problem">{t('help.problem')}</option>
                <option value="suggestion">{t('help.suggestion')}</option>
              </select>
            </label>
            <label>
              {t('help.message')}
              <textarea
                name="message"
                required
                rows={4}
                maxLength={2000}
                onChange={(event) => event.currentTarget.setCustomValidity('')}
              />
            </label>
            <p className="help-account">
              {user?.email && <strong>{user.email}</strong>}
              {t('help.account')}
            </p>
          </fieldset>
          {waitMessage && <p className="form-error" role="alert">{waitMessage}</p>}
          {error && <p className="form-error" role="alert">{t(error)}</p>}
          <Button type="submit" disabled={sending}>
            {t(sending ? 'help.sending' : error === 'help.sendError' ? 'help.retry' : 'help.send')}
          </Button>
          {error === 'help.suggestionSignIn' && <Button type="button" variant="outline" onClick={onSignIn}>{t('nav.login')}</Button>}
        </form>
      )}
    </dialog>
  )
}
