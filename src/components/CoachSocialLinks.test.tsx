import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { CoachSocialLinksBar } from './CoachSocialLinks'

afterEach(() => cleanup())

it('renders only configured valid links with noopener noreferrer and accessible labels', () => {
  render(
    <CoachSocialLinksBar
      coachName="Inés Martín"
      links={{
        instagram: 'https://www.instagram.com/inesfit',
        website: 'https://inesfit.es',
        tiktok: 'javascript:alert(1)',
      }}
    />,
  )

  const links = screen.getAllByRole('link')
  expect(links).toHaveLength(2)

  const ig = screen.getByRole('link', { name: 'Instagram de Inés Martín' })
  expect(ig).toHaveAttribute('href', 'https://www.instagram.com/inesfit')
  expect(ig).toHaveAttribute('target', '_blank')
  expect(ig).toHaveAttribute('rel', 'noopener noreferrer')

  const web = screen.getByRole('link', { name: 'Web personal de Inés Martín' })
  expect(web).toHaveAttribute('href', 'https://inesfit.es')
  expect(web).toHaveAttribute('rel', 'noopener noreferrer')
})

it('renders nothing when no valid links are configured', () => {
  const { container } = render(<CoachSocialLinksBar coachName="Inés Martín" links={{}} />)
  expect(container).toBeEmptyDOMElement()
})
