import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { iconCatalog, searchIconCatalog } from './iconCatalog'
import { IconPicker } from './IconPicker'
import { PublicFeaturedBadge, RankBadge, RankCrestSvg } from './RankEmblem'

describe('icon catalog and picker', () => {
  it('provides unique ids across all catalog groups and accent-insensitive search', () => {
    const ids = new Set(iconCatalog.map((item) => item.id))
    expect(ids.size).toBe(iconCatalog.length)
    expect(iconCatalog.length).toBeGreaterThanOrEqual(70)

    const boxing = searchIconCatalog('boxeo')
    expect(boxing.some((item) => item.id === 'boxing')).toBe(true)

    const pioneer = searchIconCatalog('pionero')
    expect(pioneer.some((item) => item.id === 'compass')).toBe(true)

    const rankIcons = searchIconCatalog('', ['ranks'])
    expect(rankIcons.map((item) => item.id)).toEqual(['rank-verified', 'rank-s', 'rank-ss', 'rank-sss'])
  })

  it('filters icons by search query and group and emits the chosen icon key', () => {
    const onChange = vi.fn()
    render(<IconPicker value="" onChange={onChange} label="Icono de prueba" defaultOpen />)

    fireEvent.change(screen.getByRole('searchbox', { name: /buscar icono de prueba/i }), {
      target: { value: 'corona' },
    })

    const crownOption = screen.getByLabelText('Corona')
    fireEvent.click(crownOption)
    expect(onChange).toHaveBeenCalledWith('crown')
  })

  it('renders distinct internal rank emblems and a unified client-facing Destacado badge', () => {
    const { container } = render(
      <>
        <RankBadge tier="destacado_s" />
        <RankBadge tier="destacado_ss" />
        <RankBadge tier="destacado_sss" />
        <RankCrestSvg tier="destacado_sss" />
        <PublicFeaturedBadge />
      </>,
    )

    expect(screen.getByText('Destacado S')).toBeInTheDocument()
    expect(screen.getByText('Destacado SS')).toBeInTheDocument()
    expect(screen.getByText('Destacado SSS')).toBeInTheDocument()
    expect(screen.getByText('Destacado')).toBeInTheDocument()
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(4)
  })
})
