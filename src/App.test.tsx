import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithRouter } from '@/test/helpers'
import { vi } from 'vitest'
import { App } from './App'

// jsdom has no GPU, so the globe is replaced.
vi.mock('@/components/viewer/createGlobeScene', () => ({
  createGlobeScene: () => ({ setPins: vi.fn(), dispose: vi.fn() })
}))

describe('App routing', () => {
  it.each(['/', '/journal'])('shows the 3-D journal at %s', (route) => {
    renderWithRouter(<App />, { route })
    expect(screen.getByRole('heading', { level: 1, name: /3-D Journal/ })).toBeInTheDocument()
  })

  it('navigates from the landing page to the contact page', async () => {
    const user = userEvent.setup()
    renderWithRouter(<App />)
    await user.click(screen.getByRole('link', { name: 'Contact' }))
    expect(
      screen.getByText('Contact me through any of the following platforms')
    ).toBeInTheDocument()
  })

  it('still serves the resume page directly', () => {
    renderWithRouter(<App />, { route: '/resume' })
    expect(screen.getByRole('heading', { level: 1, name: 'Resume' })).toBeInTheDocument()
  })

  it('shows a not-found page for unknown routes', () => {
    renderWithRouter(<App />, { route: '/nowhere' })
    expect(screen.getByRole('heading', { level: 1, name: /isn’t on the map/ })).toBeInTheDocument()
  })
})
