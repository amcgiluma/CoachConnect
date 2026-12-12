import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from './ui/button'

export function RecentList<T>({ items, label, children, className = 'account-record-list', hasMore, onExpand }: {
  items: T[]
  label: string
  children: (item: T) => ReactNode
  className?: string
  hasMore?: boolean
  onExpand?: (expanded: boolean) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const Icon = expanded ? ChevronUp : ChevronDown
  return <>
    <div id={id} className={className}>
      {(expanded ? items : items.slice(0, 3)).map(children)}
    </div>
    {(items.length > 3 || hasMore) && (
      <Button type="button" className="recent-list-toggle" variant="outline" aria-expanded={expanded}
        aria-controls={id} onClick={() => {
          setExpanded(!expanded)
          onExpand?.(!expanded)
        }}>
        {expanded ? 'Mostrar menos' : hasMore ? `Ver ${label}` : `Ver ${label} (${items.length})`}
        <Icon size={16} aria-hidden="true" />
      </Button>
    )}
  </>
}
