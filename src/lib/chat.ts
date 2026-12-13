import { useEffect, useRef } from 'react'
import { api } from './api'

export type ChatMessage = {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  service_id?: string | null
  attachment_path?: string | null
  created_at: string
  delivered_at?: string | null
  read_at?: string | null
  delivery_status?: 'sending' | 'failed'
}

// An HTTP response can arrive after the corresponding realtime event.
export function mergeMessage(items: ChatMessage[], row: ChatMessage) {
  const match = items.find(item => item.id === row.id)
  if (!match) return [...items, row]
  if (row.delivery_status && !match.delivery_status) return items
  return items.map(item => item !== match ? item : {
    ...row, read_at: row.read_at ?? item.read_at, delivered_at: row.delivered_at ?? item.delivered_at,
  })
}

export function mergeHistory(current: ChatMessage[], rows: ChatMessage[]) {
  return rows.reduce(mergeMessage, current).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
}

export function messageStatus(item: ChatMessage) {
  if (item.delivery_status === 'failed') return 'No enviado'
  if (item.delivery_status === 'sending') return 'Enviando…'
  return item.delivered_at || item.read_at ? 'Recibido' : 'Enviado'
}

export function useMessageReceipts(active: string | null, userId: string | null, messages: ChatMessage[], covered: boolean) {
  const panel = useRef<HTMLDivElement>(null)
  const previous = useRef<string>()
  const atBottom = useRef(true)
  const last = messages.at(-1)
  useEffect(() => {
    const element = panel.current
    if (!element || !active || !last) return
    if (previous.current !== active || atBottom.current || last.sender_id === userId) {
      element.scrollTop = element.scrollHeight
      atBottom.current = true
    }
    previous.current = active
    const track = () => { atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60 }
    element.addEventListener('scroll', track)
    return () => element.removeEventListener('scroll', track)
  }, [active, last?.id, userId])

  useEffect(() => {
    const element = panel.current
    if (!element || !active || !userId) return
    const incoming = messages.filter(item => item.conversation_id === active && item.sender_id !== userId && !item.read_at)
    if (!incoming.length) return
    const delivered = new Set(incoming.filter(item => item.delivered_at).map(item => item.id))
    const seen = new Set<string>()
    const visible = new Set<string>()
    let timer: number
    let cancelled = false
    const send = async (ids: string[], read: boolean) => {
      const confirmed = read ? seen : delivered
      const batch = ids.filter(id => !confirmed.has(id)).slice(0, 200)
      if (!batch.length) return
      batch.forEach(id => confirmed.add(id))
      try {
        await api(`/api/v1/conversations/${active}/read`, {
          method: 'POST', body: JSON.stringify({ message_ids: batch, read }),
        })
      } catch {
        batch.forEach(id => confirmed.delete(id))
      }
    }
    const flush = () => {
      if (cancelled) return
      const canRead = !covered && !document.hidden && document.hasFocus()
      const readIds = canRead ? [...visible] : []
      void send(readIds, true)
      void send(incoming.filter(item => !visible.has(item.id) || !canRead).map(item => item.id), false)
    }
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 150)
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.incoming!
        if (entry.isIntersecting && entry.intersectionRect.height > 0) visible.add(id)
        else visible.delete(id)
      }
      schedule()
    })
    element.querySelectorAll('[data-incoming]').forEach(node => observer.observe(node))
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('focus', schedule)
    schedule()
    return () => {
      cancelled = true
      observer.disconnect()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('focus', schedule)
    }
  }, [active, userId, messages, covered])
  return panel
}
