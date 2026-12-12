import { Check, CheckCheck, Clock3 } from 'lucide-react'
import { messageStatus, type ChatMessage } from '../lib/chat'

export function MessageDelivery({ message }: { message: ChatMessage }) {
  const status = messageStatus(message)
  if (status === 'No enviado') return <span className="delivery-failed">{status}</span>
  const Icon = status === 'Enviado' ? Check : status === 'Recibido' ? CheckCheck : Clock3
  return <span className="delivery-mark" role="img" aria-label={status} title={status}>
    <Icon aria-hidden="true" size={16} strokeWidth={2} />
  </span>
}
