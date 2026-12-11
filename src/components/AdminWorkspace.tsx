import { ChevronDown } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, useNavigate, useNavigationType } from 'react-router-dom'

const sectionGroups = [
  {
    label: 'Operaciones',
    sections: [
      { key: 'validation', label: 'Validación' },
      { key: 'users', label: 'Usuarios' },
      { key: 'moderation', label: 'Moderación' },
      { key: 'sessions', label: 'Incidencias' },
      { key: 'business', label: 'Reservas y pagos' },
    ],
  },
  {
    label: 'Comunidad',
    sections: [
      { key: 'feedback', label: 'Feedback' },
      { key: 'voting', label: 'Votaciones' },
      { key: 'recognition', label: 'Reconocimiento' },
      { key: 'loyalty', label: 'Fidelización' },
      { key: 'referrals', label: 'Invitaciones' },
    ],
  },
  {
    label: 'Catálogo y búsqueda',
    sections: [
      { key: 'catalog', label: 'Categorías' },
      { key: 'matching', label: 'Matching' },
      { key: 'showcases', label: 'Escaparates' },
    ],
  },
] as const

type AdminSection = (typeof sectionGroups)[number]['sections'][number]['key']
const sectionKeys = sectionGroups.flatMap(({ sections }) => sections.map(({ key }) => key))

export function getAdminSection(value: string | null): AdminSection {
  return sectionKeys.find((key) => key === value) ?? 'validation'
}

function sectionPath(section: AdminSection) {
  return section === 'validation' ? '/admin' : `/admin?tab=${section}`
}

export function AdminWorkspace({ section, children }: { section: AdminSection; children: ReactNode }) {
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const previousSection = useRef(section)

  useLayoutEffect(() => {
    if (section !== previousSection.current && navigationType === 'PUSH') {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    previousSection.current = section
  }, [navigationType, section])

  return (
    <section className="admin-screen">
      <h1>Administración</h1>
      <div className="admin-layout">
        <nav className="admin-nav" aria-label="Secciones de administración">
          <div className="admin-nav-groups">
            {sectionGroups.map(({ label, sections }) => (
              <div className="admin-nav-group" key={label}>
                <p aria-hidden="true">{label}</p>
                <ul aria-label={label}>
                  {sections.map(({ key, label }) => (
                    <li key={key}>
                      <Link to={sectionPath(key)} aria-current={section === key ? 'page' : undefined}>
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <label className="admin-nav-picker">
            <span>Sección</span>
            <span className="admin-nav-select">
              <select value={section} onChange={(event) => navigate(sectionPath(getAdminSection(event.currentTarget.value)))}>
                {sectionGroups.map(({ label, sections }) => (
                  <optgroup key={label} label={label}>
                    {sections.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                  </optgroup>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>
        </nav>
        <div className="admin-content">{children}</div>
      </div>
    </section>
  )
}
