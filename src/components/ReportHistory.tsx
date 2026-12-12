import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { RecentList } from './RecentList'

export type ModerationSanction = {
  id: string
  user_id: string
  kind: 'account' | 'messaging' | 'training'
  reason: string
  starts_at: string
  expires_at: string
  report_id?: string | null
  revoked_at?: string | null
  profile?: { id: string; display_name: string } | null
}

export const sanctionLabels = {
  account: 'Cuenta suspendida',
  messaging: 'Sin mensajería',
  training: 'Sin entrenamientos',
}

export const reportLabels = { open: 'Nueva', reviewing: 'En revisión', resolved: 'Resuelta', dismissed: 'Descartada' }

export type AdminReport = {
  id: string
  reported_user_id?: string | null
  reporter?: { display_name: string } | null
  reported_user?: { display_name: string } | null
  reason: string
  status: keyof typeof reportLabels
  created_at: string
  archived_at?: string | null
  details?: string
  resolution_note?: string
  message?: { body: string; created_at: string } | null
  sanctions?: ModerationSanction[]
}

const date = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
export function measurePeriod(measure: ModerationSanction) {
  if (measure.revoked_at) return 'Retirada el ' + date.format(new Date(measure.revoked_at))
  return (Date.parse(measure.expires_at) > Date.now() ? 'Vigente hasta el ' : 'Finalizó el ') + date.format(new Date(measure.expires_at))
}

export function ReportHistory({ name, reports, onClose }: {
  name: string
  reports: AdminReport[]
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const measures = reports.flatMap(report => report.sanctions ?? [])
  const active = measures.filter(item => !item.revoked_at && Date.parse(item.expires_at) > Date.now())
  const dismissed = reports.filter(item => item.status === 'dismissed').length
  return (
    <dialog className="report-history" ref={ref} aria-labelledby="report-history-title" onCancel={onClose}>
      <header>
        <div>
          <h2 id="report-history-title">Denuncias recibidas por {name}</h2>
          <p>{reports.length} en total · {dismissed} descartadas · {active.length} medidas vigentes</p>
        </div>
        <button type="button" className="icon-button" aria-label="Cerrar historial" onClick={onClose}><X aria-hidden="true" /></button>
      </header>
      <RecentList items={reports} label="todas las denuncias" className="report-history-list">
        {report => (
          <article key={report.id}>
            <header>
              <strong>{report.reason}</strong>
              <span className={`report-status ${report.status}`}>{reportLabels[report.status]}</span>
              {report.archived_at && <span className="report-status dismissed">Archivada</span>}
            </header>
            <small>{date.format(new Date(report.created_at))} · {report.reporter?.display_name || 'Usuario no disponible'}</small>
            {report.details && <p>{report.details}</p>}
            {report.resolution_note && <p><strong>Nota interna</strong> · {report.resolution_note}</p>}
            {report.sanctions?.map(item => (
              <div key={item.id} className="history-measure">
                <strong>{sanctionLabels[item.kind]}</strong>
                <span>{measurePeriod(item)}</span>
                <span>{item.reason}</span>
              </div>
            ))}
          </article>
        )}
      </RecentList>
    </dialog>
  )
}
