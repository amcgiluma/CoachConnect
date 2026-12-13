import { ChevronLeft, ChevronRight } from 'lucide-react'

export function PaginationBar({
  page,
  totalItems,
  pageSize,
  onPageChange,
  ariaLabel = 'Paginación',
  itemLabel = 'elementos',
}: {
  page: number
  totalItems: number
  pageSize: number
  onPageChange: (nextPage: number) => void
  ariaLabel?: string
  itemLabel?: string
}) {
  if (totalItems <= pageSize) return null
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * pageSize + 1
  const end = Math.min(safePage * pageSize, totalItems)

  return (
    <nav className="pro-pagination" aria-label={ariaLabel}>
      <span className="pro-pagination-info">
        Mostrando {start}–{end} de {totalItems} {itemLabel}
      </span>
      <div className="pro-pagination-actions">
        <button
          type="button"
          className="pro-page-btn"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          aria-label="Página anterior"
        >
          <ChevronLeft aria-hidden="true" /> Anterior
        </button>
        <span className="pro-page-counter">
          Página {safePage} de {totalPages}
        </span>
        <button
          type="button"
          className="pro-page-btn"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          aria-label="Página siguiente"
        >
          Siguiente <ChevronRight aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}
