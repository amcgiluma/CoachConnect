import { expect, it } from 'vitest'
import { mergeHistory, mergeMessage, messageStatus, type ChatMessage } from './chat'

const message: ChatMessage = { id: 'm', sender_id: 'a', conversation_id: 'chat', body: 'Hola', created_at: '2026-12-10T12:00:00Z' }

it('keeps confirmations when realtime beats the POST response or a stale history refresh', () => {
  const sending = { ...message, delivery_status: 'sending' as const }
  const received = { ...message, delivered_at: '2026-12-10T12:00:01Z' }
  const read = { ...received, read_at: '2026-12-10T12:00:02Z' }
  expect([sending, message, received, read].map(messageStatus)).toEqual(['Enviando…', 'Enviado', 'Recibido', 'Recibido'])
  const rows = mergeMessage([sending], read)
  expect(mergeHistory(rows, [message])).toEqual([read])
  expect(mergeMessage(rows, { ...sending, delivery_status: 'failed' })).toEqual([read])
  expect(mergeHistory([sending], [])).toEqual([sending])
})
