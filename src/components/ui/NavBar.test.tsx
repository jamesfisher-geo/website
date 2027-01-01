import { screen } from '@testing-library/react'
import { renderWithRouter } from '@/test/helpers'
import { NavBar } from './NavBar'

describe('NavBar', () => {
  it('links to the journal and contact pages, marking the current one', () => {
    renderWithRouter(<NavBar />, { route: '/contact' })
    expect(screen.getByRole('link', { name: 'James A. Fisher' })).toHaveAttribute('href', '/')
    const journal = screen.getByRole('link', { name: '3-D Journal' })
    expect(journal).toHaveAttribute('href', '/')
    expect(journal).not.toHaveAttribute('aria-current')
    const contact = screen.getByRole('link', { name: 'Contact' })
    expect(contact).toHaveAttribute('href', '/contact')
    expect(contact).toHaveAttribute('aria-current', 'page')
  })

  it('leaves out the journal link when floating over the journal', () => {
    renderWithRouter(<NavBar overlay />)
    expect(screen.getByRole('link', { name: 'Contact' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '3-D Journal' })).toBeNull()
  })
})
