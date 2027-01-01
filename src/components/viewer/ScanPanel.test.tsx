import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ScanPanel } from './ScanPanel'
import { SplatTileset } from './SplatTileset'

const tileset = new SplatTileset({
  url: 'https://example.com/tileset.json',
  title: 'Folded rock',
  description: 'Layers bent by a slow collision.',
  date: 'August, 2026',
  location: 'Crete, Greece',
  latitude: 35,
  longitude: 24,
  camera: { position: [1, 2, 3], lookAt: [0, 0, 0] },
  globe: true
})

describe('ScanPanel', () => {
  it('describes the scan', () => {
    render(<ScanPanel tileset={tileset} />)
    expect(screen.getByRole('heading', { name: 'Folded rock' })).toBeInTheDocument()
    expect(screen.getByText('Crete, Greece · August, 2026')).toBeVisible()
    expect(screen.getByText('Layers bent by a slow collision.')).toBeVisible()
  })

  it('collapses to the title and expands again', async () => {
    const user = userEvent.setup()
    render(<ScanPanel tileset={tileset} />)
    const toggle = screen.getByRole('button', { name: 'Hide description' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAccessibleName('Show description')
    expect(screen.getByText('Layers bent by a slow collision.')).not.toBeVisible()
    expect(screen.getByRole('heading', { name: 'Folded rock' })).toBeVisible()

    await user.click(toggle)
    expect(screen.getByText('Layers bent by a slow collision.')).toBeVisible()
  })
})
