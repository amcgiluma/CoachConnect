import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { Button } from './ui/button'

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLParagraphElement>(null)
  const submissionId = useRef<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)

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
    const message = String(form.get('message')).trim()
    const email = String(form.get('contact_email')).trim()
    const textarea = event.currentTarget.elements.namedItem('message') as HTMLTextAreaElement
    if (!message) {
      textarea.setCustomValidity(t('help.messageRequired'))
      textarea.reportValidity()
      return
    }
    setSending(true)
    setFailed(false)
    try {
      submissionId.current ??= crypto.randomUUID()
      await api('/api/v1/product-feedback', {
        method: 'POST',
        authenticated: false,
        body: JSON.stringify({
          submission_id: submissionId.current,
          kind: form.get('kind'),
          message,
          contact_email: email || null,
        }),
      })
      setSent(true)
    } catch {
      setFailed(true)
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
            <label>
              {t('help.email')}
              <input name="contact_email" type="email" autoComplete="email" maxLength={254} aria-describedby="help-email-hint" />
            </label>
            <p id="help-email-hint">{t('help.emailHint')}</p>
          </fieldset>
          {failed && <p className="form-error" role="alert">{t('help.sendError')}</p>}
          <Button type="submit" disabled={sending}>
            {t(sending ? 'help.sending' : failed ? 'help.retry' : 'help.send')}
          </Button>
        </form>
      )}
    </dialog>
  )
}
