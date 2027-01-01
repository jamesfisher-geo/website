import { render, screen } from '@testing-library/react'
import { ButtonAnchor } from './Button'

describe('ButtonAnchor', () => {
  it('links to the given address', () => {
    render(<ButtonAnchor href="mailto:you@example.com">Email</ButtonAnchor>)
    expect(screen.getByRole('link', { name: 'Email' })).toHaveAttribute(
      'href',
      'mailto:you@example.com'
    )
  })
})
